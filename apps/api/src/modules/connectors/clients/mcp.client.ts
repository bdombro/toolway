import {
  type CallToolResult,
  Client,
  type FetchLike,
  SdkHttpError,
  SSEClientTransport,
  StreamableHTTPClientTransport,
  UnauthorizedError,
} from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import {
  attempt,
  errorMessage,
  fail,
  type McpRemoteConfig,
  ok,
  type Result,
  type SourceMetaView,
  type StdioConfig,
} from "@toolway/shared";
import { CLIENT_INFO, MCP_VERSION_NEGOTIATION } from "@/modules/connectors/constants/connector.constants";
import type { Connection, Tool } from "@/modules/connectors/types/connector.types";
import { createOAuthFetch, createOAuthProvider } from "@/modules/oauth/providers/oauth-client.provider";
import { findSource } from "@/modules/sources/repositories/source.repository";
import type { SourceKey } from "@/modules/sources/types/source.types";

/** Converts MCP tool results into Toolway's shared connector result. */
const unwrapToolResult = (result: CallToolResult): Result<unknown> => {
  const text = result.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n");
  if (result.isError) return fail("TOOL_FAILED", text || undefined, result.structuredContent);
  if (result.structuredContent) return ok(result.structuredContent);
  if (result.content.length !== 1 || result.content[0]?.type !== "text") return ok(result.content);
  try {
    return ok(JSON.parse(text));
  } catch {
    return ok(text);
  }
};

/** Explains a failed connection using the upstream HTTP error when available. */
const connectionErrorMessage = (url: URL, error: unknown) => {
  const body = error instanceof SdkHttpError ? error.data.text : undefined;
  const message = typeof body === "string" && body ? body : errorMessage(error);
  const oauthBody = message.match(/Raw body:\s*([\s\S]*)$/)?.[1]?.trim();
  const httpStatus =
    error instanceof SdkHttpError ? String(error.status) : message.match(/\bHTTP (\d{3})\b/)?.[1];
  if (httpStatus === "403") {
    return "Access denied (403): The server rejected your request. The token may be invalid or expired.";
  }
  if (httpStatus && oauthBody) return `${url.host} rejected the request (HTTP ${httpStatus}): ${oauthBody}`;

  const jsonStart = message.indexOf("{");
  if (jsonStart >= 0) {
    try {
      const body = JSON.parse(message.slice(jsonStart)) as {
        /** Short provider error code. */
        error?: unknown;
        /** Provider explanation suitable for display. */
        error_description?: unknown;
      };
      if (typeof body.error_description === "string" && body.error_description.trim()) {
        return body.error_description.trim();
      }
      if (typeof body.error === "string" && body.error.trim()) return `Authentication failed: ${body.error}.`;
    } catch {}
  }

  if (/certificate|tls|ssl/i.test(message)) {
    return `Could not establish a verified TLS connection to ${url.host}: ${message}`;
  }
  return message.replace(/^Streamable HTTP error: Error POSTing to endpoint:\s*/, "");
};

/** Reads the negotiated version and advertised server metadata. */
const readMeta = (client: Client, transport: string): SourceMetaView => {
  const server = client.getServerVersion();
  const capabilities = client.getServerCapabilities();
  return {
    protocolVersion: client.getNegotiatedProtocolVersion() ?? null,
    transport,
    serverName: server?.name ?? null,
    serverVersion: server?.version ?? null,
    capabilities: capabilities ? Object.keys(capabilities) : [],
  };
};

/** Marks a 2025-era session rejected before the upstream executed the POST. */
class RejectedMcpSession extends Error {
  constructor() {
    super("Upstream rejected the MCP session");
  }
}

/** Loads every page of tool declarations and binds calls to the active client. */
export const loadConnection = async (
  client: Client,
  source: string,
  meta: SourceMetaView,
  useClient = <T>(run: (active: Client) => Promise<T>) => run(client),
  close = () => client.close(),
): Promise<Result<Connection>> =>
  attempt(
    () =>
      useClient(async (active) => {
        const tools: Tool[] = [];
        let cursor: string | undefined;
        do {
          const page = await active.listTools({ cursor });
          for (const tool of page.tools) {
            tools.push({
              name: tool.name,
              source,
              description: tool.description ?? "",
              inputSchema: tool.inputSchema,
              outputSchema: tool.outputSchema,
              call: async (args) => {
                const called = await attempt(
                  () => useClient((current) => current.callTool({ name: tool.name, arguments: args })),
                  "TOOL_FAILED",
                );
                return called.error ? called : unwrapToolResult(called.data);
              },
            });
          }
          cursor = page.nextCursor;
        } while (cursor);
        return { meta, instructions: active.getInstructions()?.trim() || undefined, tools, close };
      }),
    "CONNECTION_FAILED",
  );

/** Connects to an HTTP source and renews explicitly rejected 2025-era sessions. */
export const connectMcpRemote = async (key: SourceKey, config: McpRemoteConfig): Promise<Result<Connection>> => {
  const oauth = findSource(key).data?.oauth;
  if (oauth?.customClient && !oauth.tokens) return fail("NEEDS_AUTH");
  const url = new URL(config.url);
  const hasAuthorizationHeader = Object.keys(config.headers).some((name) => name.toLowerCase() === "authorization");
  let authRequired = false;
  const makeOptions = (freshSession = false) => {
    const upstreamFetch = createOAuthFetch(key);
    const tokens = (freshSession ? findSource(key).data?.oauth : oauth)?.tokens;
    const headers = freshSession
      ? Object.fromEntries(Object.entries(config.headers).filter(([name]) => name.toLowerCase() !== "mcp-session-id"))
      : config.headers;
    const fetchUpstream: FetchLike = async (input, init) => {
      const response = await upstreamFetch(input, init);
      if (!hasAuthorizationHeader && !tokens && response.status === 401) {
        authRequired = true;
        await response.body?.cancel();
        throw new UnauthorizedError("Authentication required");
      }
      return response;
    };
    return {
      ...(hasAuthorizationHeader ? {} : { authProvider: createOAuthProvider(key) }),
      requestInit: { headers },
      fetch: fetchUpstream,
    };
  };
  const startStreamable = (freshSession = false) => {
    const client = new Client(CLIENT_INFO, { versionNegotiation: MCP_VERSION_NEGOTIATION });
    const options = makeOptions(freshSession);
    const state = { expired: false, pending: 0 };
    const transport = new StreamableHTTPClientTransport(url, {
      ...options,
      fetch: async (input, request) => {
        const response = await options.fetch(input, request);
        if (response.status !== 404 || !transport.sessionId) return response;
        const headers = new Headers(request?.headers);
        if (
          headers.get("mcp-session-id") !== transport.sessionId ||
          headers.get("mcp-protocol-version") !== client.getNegotiatedProtocolVersion()
        ) {
          return response;
        }
        state.expired = true;
        // A rejected resumption GET does not tell us whether the original POST ran.
        if (request?.method !== "POST") return response;
        try {
          await response.body?.cancel();
        } catch {
          // The status already established that the session was rejected.
        }
        throw new RejectedMcpSession();
      },
    });
    return { client, state, ready: client.connect(transport) };
  };
  const initial = startStreamable();
  try {
    await initial.ready;
  } catch (streamableError) {
    if (authRequired || streamableError instanceof UnauthorizedError) return fail("NEEDS_AUTH");
    try {
      const client = new Client(CLIENT_INFO);
      const transport = new SSEClientTransport(url, makeOptions());
      await client.connect(transport);
      const loaded = await loadConnection(client, key.name, readMeta(client, "sse"));
      if (loaded.error) await client.close();
      return loaded;
    } catch (sseError) {
      if (authRequired || sseError instanceof UnauthorizedError) return fail("NEEDS_AUTH");
      return fail("CONNECTION_FAILED", connectionErrorMessage(url, streamableError));
    }
  }
  let active = initial;
  const clients = new Set([initial.client]);
  let replacement: Promise<typeof active> | undefined;
  let closed = false;
  const release = (session: typeof active) => {
    if (session !== active && session.state.pending === 0 && clients.delete(session.client))
      void session.client.close();
  };
  const renew = (expired: typeof active) => {
    if (closed) throw new Error("MCP connection is closed");
    if (replacement) return replacement;
    if (expired !== active) return active;
    const next = startStreamable(true);
    clients.add(next.client);
    replacement = next.ready
      .then(
        () => {
          if (closed) throw new Error("MCP connection is closed");
          active = next;
          release(expired);
          return next;
        },
        (error) => {
          clients.delete(next.client);
          throw error;
        },
      )
      .finally(() => {
        replacement = undefined;
      });
    return replacement;
  };
  const useClient = async <T>(run: (client: Client) => Promise<T>): Promise<T> => {
    let session = active.state.expired ? await renew(active) : active;
    for (let retried = false; ; retried = true) {
      if (closed) throw new Error("MCP connection is closed");
      session.state.pending++;
      try {
        return await run(session.client);
      } catch (error) {
        if (retried || !(error instanceof RejectedMcpSession)) throw error;
      } finally {
        session.state.pending--;
        release(session);
      }
      session = await renew(session);
    }
  };
  const close = async () => {
    closed = true;
    const closing = [...clients].map((client) => client.close());
    clients.clear();
    await Promise.all(closing);
  };
  const loaded = await loadConnection(
    initial.client,
    key.name,
    readMeta(initial.client, "streamable-http"),
    useClient,
    close,
  );
  if (loaded.error) await close();
  return loaded;
};

/** Negotiates with a subprocess and closes it if loading its catalog fails. */
export const connectStdio = async ({ name }: SourceKey, config: StdioConfig): Promise<Result<Connection>> => {
  const client = new Client(CLIENT_INFO, { versionNegotiation: MCP_VERSION_NEGOTIATION });
  const transport = new StdioClientTransport({
    command: config.command,
    args: config.args,
    env: { PATH: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin", HOME: process.env.HOME ?? "/tmp", ...config.env },
    stderr: "ignore",
  });
  const connected = await attempt(() => client.connect(transport), "CONNECTION_FAILED");
  if (connected.error) return connected;
  const loaded = await loadConnection(client, name, readMeta(client, "stdio"));
  if (loaded.error) await client.close();
  return loaded;
};
