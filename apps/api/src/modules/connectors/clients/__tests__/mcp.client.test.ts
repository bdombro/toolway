import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { JSONRPCNotification, JSONRPCRequest } from "@modelcontextprotocol/client";
import { env } from "@/config/env";
import { connectMcpRemote, connectStdio } from "@/modules/connectors/clients/mcp.client";
import type { Connection } from "@/modules/connectors/types/connector.types";
import { startMcpUpstream } from "../../../../../test/gateway-helpers";

const upstream = startMcpUpstream();
const key = { organizationId: "org-mcp-client", name: "upstream" };
const previousAllowPrivate = env.TOOLWAY_ALLOW_PRIVATE_URLS;
const fixture = join(import.meta.dir, "../../../../../test/fixtures/mcp-stdio-server.ts");

const remote = (path: string, headers: Record<string, string> = {}) =>
  connectMcpRemote(key, { kind: "mcp", url: upstream.url(path), headers });

const callOf = (connection: Connection, name: string) => {
  const tool = connection.tools.find((candidate) => candidate.name === name);
  if (!tool) throw new Error(`missing ${name}`);
  return tool.call;
};

let connection: Connection;

beforeAll(async () => {
  env.TOOLWAY_ALLOW_PRIVATE_URLS = true;
  const connected = await remote("/mcp", { "x-upstream": "yes" });
  if (connected.error) throw new Error(connected.error.message);
  connection = connected.data;
});

afterAll(async () => {
  await connection.close();
  env.TOOLWAY_ALLOW_PRIVATE_URLS = previousAllowPrivate;
  upstream.server.stop(true);
});

describe("connectMcpRemote", () => {
  test("loads every page of tools and forwards configured headers", () => {
    expect(connection.meta).toMatchObject({ protocolVersion: "2026-07-28", transport: "streamable-http" });
    expect(connection.tools.map((tool) => tool.name)).toEqual([
      "echo",
      "structured",
      "failing",
      "failing_silent",
      "image",
      "plain",
      "multi",
      "throws",
    ]);
    expect(connection.tools.find((tool) => tool.name === "throws")?.description).toBe("");
    expect(connection.tools.find((tool) => tool.name === "structured")?.outputSchema).toEqual({
      type: "object",
      properties: { value: { type: "number" } },
      required: ["value"],
    });
    expect(connection.tools.every((tool) => tool.source === "upstream")).toBe(true);
    expect(upstream.seenHeaders.some((headers) => headers["x-upstream"] === "yes")).toBe(true);
  });

  test("unwraps each kind of tool result", async () => {
    expect(await callOf(connection, "echo")({ a: 1 })).toEqual({ data: { a: 1 }, error: null });
    expect(await callOf(connection, "structured")({})).toEqual({ data: { value: 1 }, error: null });
    expect(await callOf(connection, "plain")({})).toEqual({ data: "not json", error: null });
    expect((await callOf(connection, "image")({})).data).toEqual([
      { type: "image", data: "aGk=", mimeType: "image/png" },
    ]);
    expect((await callOf(connection, "multi")({})).data).toHaveLength(2);
  });

  test("maps tool errors and protocol errors to TOOL_FAILED", async () => {
    const failing = await callOf(connection, "failing")({});
    expect(failing.error).toEqual({
      code: "TOOL_FAILED",
      message: "upstream exploded",
      status: 502,
      details: { error: { code: "INVALID_INPUT", details: [{ path: ["value"], message: "Expected a number" }] } },
    });
    const silent = await callOf(connection, "failing_silent")({});
    expect(silent.error?.code).toBe("TOOL_FAILED");
    const thrown = await callOf(connection, "throws")({});
    expect(thrown.error?.code).toBe("TOOL_FAILED");
    expect(thrown.error?.message).toContain("no handler for throws");
  });

  test("returns NEEDS_AUTH when the streamable endpoint asks for OAuth", async () => {
    const result = await remote("/locked");
    expect(result.error?.code).toBe("NEEDS_AUTH");
  });

  test("returns NEEDS_AUTH when only the SSE fallback asks for OAuth", async () => {
    const result = await remote("/sse-locked");
    expect(result.error?.code).toBe("NEEDS_AUTH");
  });

  test.each(["Authorization", "authorization"])(
    "does not start OAuth when %s is configured explicitly",
    async (header) => {
      const result = await remote("/locked", { [header]: "Bearer invalid" });
      expect(result.error?.code).toBe("CONNECTION_FAILED");
      expect(result.error?.message).toBe("Authentication required: the token is invalid or has expired.");
      expect(result.error?.message).not.toContain("OAuth error response");
    },
  );

  test("explains forbidden authentication responses", async () => {
    const result = await remote("/forbidden", { Authorization: "Bearer invalid" });
    expect(result.error?.message).toBe(
      "Access denied (403): The server rejected your request. The token may be invalid or expired.",
    );
  });

  test("explains an upstream authentication error with no description", async () => {
    const result = await remote("/invalid-client", { Authorization: "Bearer invalid" });
    expect(result.error).toMatchObject({
      code: "CONNECTION_FAILED",
      message: "Authentication failed: invalid_client.",
    });
  });

  test("explains a TLS negotiation failure", async () => {
    const url = new URL(upstream.url("/mcp"));
    url.protocol = "https:";
    const result = await connectMcpRemote(key, { kind: "mcp", url: url.href, headers: {} });
    expect(result.error?.code).toBe("CONNECTION_FAILED");
    expect(result.error?.message).toContain(`Could not establish a verified TLS connection to ${url.host}`);
  });

  test("returns CONNECTION_FAILED with the streamable error when both transports fail", async () => {
    const result = await remote("/nowhere");
    expect(result.error?.code).toBe("CONNECTION_FAILED");
    expect(result.error?.message).toBe("not found");
  });

  test.each(["concurrent expiry", "repeated rejection", "failed renewal", "lost reply", "stateless 404"] as const)(
    "handles %s without duplicate tool execution",
    async (scenario) => {
      const initializationSessions: (string | null)[] = [];
      const calls: (string | null)[] = [];
      let executions = 0;
      const bothExpiredCalls = Promise.withResolvers<void>();
      const server = Bun.serve({
        port: 0,
        hostname: "127.0.0.1",
        fetch: async (request) => {
          if (request.method !== "POST") return new Response(null, { status: 405 });
          if (
            request.headers.get("x-upstream") !== "recovery-test" ||
            request.headers.get("authorization") !== "Bearer recovery-fixture"
          ) {
            return new Response(null, { status: 403 });
          }
          const session = request.headers.get("mcp-session-id");
          const message = (await request.json()) as JSONRPCRequest | JSONRPCNotification;
          if (!("id" in message)) return new Response(null, { status: 202 });
          const result = (value: unknown, headers?: ResponseInit["headers"]) =>
            Response.json({ jsonrpc: "2.0", id: message.id, result: value }, { headers });
          if (message.method === "server/discover") {
            return Response.json({ jsonrpc: "2.0", id: message.id, error: { code: -32601, message: "Method not found" } });
          }
          if (message.method === "initialize") {
            initializationSessions.push(session);
            if (scenario === "failed renewal" && initializationSessions.length === 2) {
              return new Response("Temporarily unavailable", { status: 503 });
            }
            return result(
              {
                protocolVersion: "2025-11-25",
                capabilities: { tools: {} },
                serverInfo: { name: "fixture", version: "1" },
              },
              scenario === "stateless 404"
                ? undefined
                : { "mcp-session-id": `session-${initializationSessions.length}` },
            );
          }
          if (message.method === "tools/list") {
            return result({ tools: [{ name: "increment", inputSchema: { type: "object" } }] });
          }
          calls.push(session);
          if (scenario === "concurrent expiry" && session === "session-1") {
            if (calls.length === 2) bothExpiredCalls.resolve();
            await bothExpiredCalls.promise;
            return new Response(
              new ReadableStream({
                start(controller) {
                  controller.enqueue(new TextEncoder().encode("Session not found"));
                },
              }),
              { status: 404 },
            );
          }
          if (scenario === "repeated rejection" || scenario === "stateless 404") {
            return new Response("Not found", { status: 404 });
          }
          if (scenario === "failed renewal" && session === "session-1") {
            return new Response("Session not found", { status: 404 });
          }
          executions++;
          if (scenario === "lost reply") {
            return new Response("{", { headers: { "content-type": "application/json" } });
          }
          return result({ content: [], structuredContent: { incremented: true } });
        },
      });
      try {
        const connected = await connectMcpRemote(key, {
          kind: "mcp",
          url: server.url.href,
          headers: { "x-upstream": "recovery-test", Authorization: "Bearer recovery-fixture" },
        });
        if (connected.error) throw new Error(connected.error.message);
        try {
          expect(connected.data.meta?.protocolVersion).toBe("2025-11-25");
          const increment = callOf(connected.data, "increment");
          if (scenario === "concurrent expiry") {
            expect(await Promise.all([increment({}), increment({})])).toEqual([
              { data: { incremented: true }, error: null },
              { data: { incremented: true }, error: null },
            ]);
            expect(initializationSessions).toEqual([null, null]);
            expect(calls).toEqual(["session-1", "session-1", "session-2", "session-2"]);
            expect(executions).toBe(2);
          } else if (scenario === "failed renewal") {
            expect((await increment({})).error?.message).toContain("Temporarily unavailable");
            expect(calls).toEqual(["session-1"]);
            expect(await increment({})).toEqual({ data: { incremented: true }, error: null });
            expect(initializationSessions).toEqual([null, null, null]);
            expect(calls).toEqual(["session-1", "session-3"]);
            expect(executions).toBe(1);
          } else {
            expect((await increment({})).error?.code).toBe("TOOL_FAILED");
            expect(initializationSessions).toEqual(scenario === "repeated rejection" ? [null, null] : [null]);
            expect(calls).toEqual(
              scenario === "repeated rejection"
                ? ["session-1", "session-2"]
                : [scenario === "stateless 404" ? null : "session-1"],
            );
            expect(executions).toBe(scenario === "lost reply" ? 1 : 0);
          }
        } finally {
          await connected.data.close();
        }
      } finally {
        server.stop(true);
      }
    },
  );
});

describe("connectStdio", () => {
  test.each(["2026-07-28", "2025-11-25"])("spawns a %s server and calls its tools", async (version) => {
    const connected = await connectStdio(
      { organizationId: "org-mcp-client", name: "local" },
      { kind: "stdio", command: process.execPath, args: [fixture], env: { FIXTURE_PROTOCOL_VERSION: version } },
    );
    if (connected.error) throw new Error(connected.error.message);
    try {
      expect(connected.data.meta).toMatchObject({ protocolVersion: version, transport: "stdio" });
      expect(connected.data.tools.map((tool) => `${tool.source}.${tool.name}`)).toEqual(["local.shout"]);
      expect(await callOf(connected.data, "shout")({ text: "hi" })).toEqual({ data: { shouted: "HI" }, error: null });
    } finally {
      await connected.data.close();
    }
  });

  test("fails with CONNECTION_FAILED when the command does not exist", async () => {
    const result = await connectStdio(
      { organizationId: "org-mcp-client", name: "missing" },
      { kind: "stdio", command: "/nonexistent/toolway-command", args: [], env: {} },
    );
    expect(result.error?.code).toBe("CONNECTION_FAILED");
  });
});
