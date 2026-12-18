import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { ImportView, OAuthStartView, SourcesSummaryView, SourceToolsView, SourceView } from "@toolway/shared";
import { db } from "@/db/connection";
import { scopesFor } from "@/modules/google/utils/google-scopes";
import { approveCliAuth, pollCliAuth, startCliAuth } from "@/modules/cli/services/cli-auth.service";
import { findOAuthAttempt } from "@/modules/oauth/repositories/oauth-attempt.repository";
import { findSource, updateOAuth } from "@/modules/sources/repositories/source.repository";
import { body, call, createApiKey, signUp, type TestAccount } from "../../../../../test/helpers";
import {
  closedUrl,
  FAKE_ACCESS_TOKEN,
  type FakeMcpServer,
  INLINE_SPEC,
  startFakeMcp,
  withEnv,
} from "../../../../../test/sources-helpers";

let account: TestAccount;
let apiKey: string;
let userKey: string;
let open: FakeMcpServer;
let locked: FakeMcpServer;
const restores: (() => void)[] = [];

beforeAll(async () => {
  restores.push(withEnv("TOOLWAY_ALLOW_PRIVATE_URLS", true));
  account = await signUp("Sources Owner");
  apiKey = (await createApiKey(account, "sources")).key;
  const cliAuth = startCliAuth({ device: "sources-test" });
  if (cliAuth.error) throw new Error(cliAuth.error.message);
  await approveCliAuth(account.organizationId, account.userId, cliAuth.data.code);
  userKey = pollCliAuth(cliAuth.data.pollToken).data?.apiKey ?? "";
  open = startFakeMcp({ instructions: "Always echo clearly." });
  locked = startFakeMcp({ requireToken: true });
});

afterAll(() => {
  for (const restore of restores.reverse()) restore();
  open.stop();
  locked.stop();
});

const create = (name: string, config: Record<string, unknown>, auth: { cookie?: string; bearer?: string } = {}) =>
  call("/v1/sources", { method: "POST", json: { name, config }, ...(auth.bearer ? auth : { cookie: account.cookie }) });

describe("create and read", () => {
  test("creates an mcp source that connects and lists its tools", async () => {
    const response = await create("open_mcp", { kind: "mcp", url: open.mcpUrl, headers: { "x-token": "secret" } });
    expect(response.status).toBe(201);
    const { data } = await body<SourceView>(response);
    expect(data.status).toBe("ok");
    expect(data.toolCount).toBe(1);
    expect(data.enabled).toBe(true);
    expect(data.config).toMatchObject({ headers: { "x-token": "secret" } });
  });

  test("marks a protected mcp source as needing auth", async () => {
    const response = await create("locked_mcp", { kind: "mcp", url: locked.mcpUrl });
    const { data } = await body<SourceView>(response);
    expect(data.status).toBe("needs_auth");
  });

  test("marks an unreachable source as error", async () => {
    const response = await create("down_mcp", { kind: "mcp", url: closedUrl() });
    const { data } = await body<SourceView>(response);
    expect(data.status).toBe("error");
    expect(data.error).toBeTruthy();
  });

  test("creates an openapi source from an inline spec", async () => {
    const response = await create("inline_api", {
      kind: "openapi",
      spec: INLINE_SPEC,
      headers: { authorization: "k" },
      query: { token: "q" },
    });
    const { data } = await body<SourceView>(response);
    expect(data.status).toBe("ok");
    expect(data.toolCount).toBe(1);
  });

  test("session sees the raw config and api keys see it redacted", async () => {
    const asSession = await body<SourceView[]>(await call("/v1/sources", { cookie: account.cookie }));
    const sessionInline = asSession.data.find((view) => view.name === "inline_api");
    expect(sessionInline?.config).toMatchObject({ headers: { authorization: "k" }, query: { token: "q" } });
    const asKey = await body<SourceView[]>(await call("/v1/sources", { bearer: apiKey }));
    const keyInline = asKey.data.find((view) => view.name === "inline_api");
    expect(keyInline?.config).toMatchObject({ headers: { authorization: "••••••" }, query: { token: "••••••" } });
    const keyMcp = asKey.data.find((view) => view.name === "open_mcp");
    expect(keyMcp?.config).toMatchObject({ headers: { "x-token": "••••••" } });
  });

  test("filters the list by status", async () => {
    const { data } = await body<SourceView[]>(await call("/v1/sources?status=needs_auth", { cookie: account.cookie }));
    expect(data.map((view) => view.name)).toEqual(["locked_mcp"]);
  });

  test("reads one source raw for sessions and redacted for api keys", async () => {
    const raw = await body<SourceView>(await call("/v1/sources/open_mcp", { cookie: account.cookie }));
    expect(raw.data.config).toMatchObject({ headers: { "x-token": "secret" } });
    const redacted = await body<SourceView>(await call("/v1/sources/open_mcp", { bearer: apiKey }));
    expect(redacted.data.config).toMatchObject({ headers: { "x-token": "••••••" } });
  });

  test("returns SOURCE_NOT_FOUND for unknown names", async () => {
    const asSession = await call("/v1/sources/missing", { cookie: account.cookie });
    expect(asSession.status).toBe(404);
    expect((await body(asSession)).error?.code).toBe("SOURCE_NOT_FOUND");
    const asKey = await call("/v1/sources/missing", { bearer: apiKey });
    expect((await body(asKey)).error?.code).toBe("SOURCE_NOT_FOUND");
  });

  test("summarizes enabled tools and sources needing attention", async () => {
    const { data } = await body<SourcesSummaryView>(await call("/v1/sources/summary", { cookie: account.cookie }));
    expect(data).toEqual({ total: 4, tools: 2, attention: 2 });
  });

  test("summary of an empty organization is zero", async () => {
    const other = await signUp("Empty");
    const { data } = await body<SourcesSummaryView>(await call("/v1/sources/summary", { cookie: other.cookie }));
    expect(data).toEqual({ total: 0, tools: 0, attention: 0 });
  });
});

describe("policy", () => {
  test("refuses stdio sources while the flag is off", async () => {
    const restore = withEnv("TOOLWAY_ENABLE_STDIO", false);
    try {
      const response = await create("cmd", { kind: "stdio", command: "echo" });
      expect(response.status).toBe(403);
    } finally {
      restore();
    }
  });

  test("lets organization agent keys create stdio sources when the flag is on", async () => {
    const restore = withEnv("TOOLWAY_ENABLE_STDIO", true);
    try {
      const response = await create(
        "agent_cmd",
        { kind: "stdio", command: "toolway-command-that-does-not-exist" },
        { bearer: apiKey },
      );
      expect(response.status).toBe(201);
      expect((await body<SourceView>(response)).data.status).toBe("error");
    } finally {
      restore();
    }
  });

  test("lets the owner create a stdio source and redacts its env for api keys", async () => {
    const restore = withEnv("TOOLWAY_ENABLE_STDIO", true);
    try {
      const response = await create("cmd_local", {
        kind: "stdio",
        command: "toolway-command-that-does-not-exist",
        env: { SECRET: "value" },
      });
      expect(response.status).toBe(201);
      const { data } = await body<SourceView>(response);
      expect(data.status).toBe("error");
      const redacted = await body<SourceView>(await call("/v1/sources/cmd_local", { bearer: apiKey }));
      expect(redacted.data.config).toMatchObject({ env: { SECRET: "••••••" } });
    } finally {
      restore();
    }
  });

  test("refuses private urls when they are not allowed", async () => {
    const restore = withEnv("TOOLWAY_ALLOW_PRIVATE_URLS", false);
    try {
      const response = await create("private", { kind: "mcp", url: "http://127.0.0.1:9/mcp" });
      expect(response.status).toBe(403);
      expect((await body(response)).error?.message).toBe(
        "127.0.0.1 resolves to a private network address. Allow it with TOOLWAY_ALLOW_PRIVATE_URLS=true.",
      );
    } finally {
      restore();
    }
  });
});

describe("update, test and remove", () => {
  test("disables and re-enables a source", async () => {
    const disabled = await call("/v1/sources/open_mcp", {
      method: "PATCH",
      cookie: account.cookie,
      json: { enabled: false },
    });
    expect((await body<SourceView>(disabled)).data.enabled).toBe(false);
    const enabled = await call("/v1/sources/open_mcp", {
      method: "PATCH",
      cookie: account.cookie,
      json: { enabled: true },
    });
    const { data } = await body<SourceView>(enabled);
    expect(data.enabled).toBe(true);
    expect(data.status).toBe("ok");
  });

  test("replaces the config of a source", async () => {
    const response = await call("/v1/sources/down_mcp", {
      method: "PATCH",
      cookie: account.cookie,
      json: { config: { kind: "mcp", url: open.mcpUrl } },
    });
    expect((await body<SourceView>(response)).data.status).toBe("ok");

    const custom = await call("/v1/sources", {
      method: "POST",
      cookie: account.cookie,
      json: {
        name: "with_client",
        config: { kind: "mcp", url: open.mcpUrl, headers: { "X-Custom": "1" } },
        oauthClient: { clientId: "cid" },
      },
    });
    expect((await body<SourceView>(custom)).data.status).toBe("needs_auth");

    const switched = await call("/v1/sources/with_client", {
      method: "PATCH",
      cookie: account.cookie,
      json: { config: { kind: "mcp", url: open.mcpUrl, headers: { Authorization: "Bearer token" } }, oauthClient: null },
    });
    expect((await body<SourceView>(switched)).data.status).toBe("ok");

    const changedKind = await call("/v1/sources/with_client", {
      method: "PATCH",
      cookie: account.cookie,
      json: { config: { kind: "openapi", spec: INLINE_SPEC, baseUrl: open.base } },
    });
    expect((await body<SourceView>(changedKind)).data.status).toBe("ok");
  });

  test("rejects a config update that breaks the policy", async () => {
    const response = await call("/v1/sources/down_mcp", {
      method: "PATCH",
      cookie: account.cookie,
      json: { config: { kind: "mcp", url: "ftp://example.com/mcp" } },
    });
    expect(response.status).toBe(400);
  });

  test("updating an unknown source fails", async () => {
    const response = await call("/v1/sources/missing", {
      method: "PATCH",
      cookie: account.cookie,
      json: { enabled: true },
    });
    expect(response.status).toBe(404);
  });

  test("tests a source connection on demand", async () => {
    const response = await call("/v1/sources/inline_api/test", { method: "POST", cookie: account.cookie });
    expect((await body<SourceView>(response)).data.status).toBe("ok");
  });

  test("removes a source and then reports it missing", async () => {
    const removed = await call("/v1/sources/down_mcp", { method: "DELETE", cookie: account.cookie });
    expect(removed.status).toBe(200);
    const again = await call("/v1/sources/down_mcp", { method: "DELETE", cookie: account.cookie });
    expect(again.status).toBe(404);
  });
});

describe("import", () => {
  test("imports sources with oauth tokens and skips the ones the policy refuses", async () => {
    const restore = withEnv("TOOLWAY_ENABLE_STDIO", false);
    try {
      const response = await call("/v1/sources/import", {
        method: "POST",
        cookie: account.cookie,
        json: {
          sources: [
            {
              name: "imported_locked",
              config: { kind: "mcp", url: locked.mcpUrl },
              oauth: {
                clientId: "client",
                clientSecret: "secret",
                accessToken: FAKE_ACCESS_TOKEN,
                refreshToken: "refresh",
                scope: "read",
                expiresAt: Date.now() + 3_600_000,
              },
            },
            {
              name: "imported_expired",
              config: { kind: "mcp", url: locked.mcpUrl },
              oauth: { clientId: "client", refreshToken: "refresh", expiresAt: 1 },
            },
            { name: "imported_cmd", config: { kind: "stdio", command: "echo" } },
          ],
        },
      });
      const { data } = await body<ImportView>(response);
      expect(data.imported).toEqual(["imported_locked", "imported_expired"]);
      expect(data.connected).toEqual(["imported_locked"]);
      expect(data.skipped.map((item) => item.name)).toEqual(["imported_cmd"]);
      const stored = findSource({ organizationId: account.organizationId, name: "imported_locked" });
      expect(stored.data?.oauth).toMatchObject({
        imported: true,
        client: { client_id: "client", client_secret: "secret" },
        tokens: { access_token: FAKE_ACCESS_TOKEN, refresh_token: "refresh", scope: "read" },
      });
      const expired = findSource({ organizationId: account.organizationId, name: "imported_expired" });
      expect(expired.data?.status).toBe("needs_auth");
    } finally {
      restore();
    }
  });

  test("imports from a client config file", async () => {
    const response = await call("/v1/sources/import", {
      method: "POST",
      cookie: account.cookie,
      json: { config: JSON.stringify({ mcpServers: { from_file: { url: open.mcpUrl } } }) },
    });
    const { data } = await body<ImportView>(response);
    expect(data).toEqual({ imported: ["from_file"], connected: ["from_file"], skipped: [] });
  });

  test("keeps a connected source untouched when it is imported again", async () => {
    const again = await call("/v1/sources/import", {
      method: "POST",
      cookie: account.cookie,
      json: {
        sources: [
          {
            name: "from_file",
            config: { kind: "mcp", url: locked.mcpUrl },
            oauth: { clientId: "stale", refreshToken: "stale", expiresAt: 1 },
          },
        ],
      },
    });
    const { data } = await body<ImportView>(again);
    expect(data).toEqual({ imported: ["from_file"], connected: ["from_file"], skipped: [] });
    const stored = findSource({ organizationId: account.organizationId, name: "from_file" });
    expect(stored.data?.config).toMatchObject({ url: open.mcpUrl });
    expect(stored.data?.oauth.imported).toBeUndefined();
  });

  test("rejects an invalid client config file", async () => {
    const response = await call("/v1/sources/import", {
      method: "POST",
      cookie: account.cookie,
      json: { config: "{oops" },
    });
    expect(response.status).toBe(400);
  });

  test("re-importing a disconnected source with a new callbackPath invalidates OAuth", async () => {
    const response = await call("/v1/sources/import", {
      method: "POST",
      cookie: account.cookie,
      json: {
        sources: [{ name: "locked_mcp", config: { kind: "mcp", url: locked.mcpUrl, callbackPath: "/reimported" } }],
      },
    });
    const { data } = await body<ImportView>(response);
    expect(data).toEqual({ imported: ["locked_mcp"], connected: [], skipped: [] });
    const stored = findSource({ organizationId: account.organizationId, name: "locked_mcp" });
    expect(stored.data?.status).toBe("needs_auth");
  });
});

describe("detect auth", () => {
  const detect = async (url: string) => {
    const response = await call("/v1/sources/detect-auth", { method: "POST", json: { url }, cookie: account.cookie });
    return (await body<{ auth: string }>(response)).data.auth;
  };

  test("tells open, oauth and unreachable servers apart", async () => {
    expect(await detect(open.mcpUrl)).toBe("none");
    expect(await detect(locked.mcpUrl)).toBe("oauth");
    expect(await detect(closedUrl())).toBe("unknown");
  });
});

describe("oauth start", () => {
  test("refuses oauth for non mcp sources", async () => {
    const response = await call("/v1/sources/inline_api/oauth", { method: "POST", cookie: account.cookie });
    expect((await body(response)).error?.code).toBe("OAUTH_UNSUPPORTED");
  });

  test("refuses oauth for unknown sources", async () => {
    const response = await call("/v1/sources/missing/oauth", { method: "POST", cookie: account.cookie });
    expect(response.status).toBe(404);
  });

  test("starts oauth and drops imported credentials", async () => {
    const response = await call("/v1/sources/imported_locked/oauth", { method: "POST", cookie: account.cookie });
    const { data } = await body<OAuthStartView>(response);
    expect(data.authorizationUrl).toStartWith(`${locked.base}/authorize`);
    const stored = findSource({ organizationId: account.organizationId, name: "imported_locked" });
    expect(stored.data?.oauth.imported).toBeUndefined();
    expect(stored.data?.oauth.tokens).toBeUndefined();
    expect(stored.data?.oauth.client?.client_id).toBe("fake-client");
    const state = new URL(data.authorizationUrl ?? "").searchParams.get("state") ?? "";
    expect(findOAuthAttempt(state).data).toMatchObject({
      organizationId: account.organizationId,
      sourceName: "imported_locked",
    });
  });

  test("reports OAUTH_FAILED when discovery breaks", async () => {
    const down = closedUrl();
    await create("oauth_down", { kind: "mcp", url: down });
    const response = await call("/v1/sources/oauth_down/oauth", { method: "POST", cookie: account.cookie });
    expect((await body(response)).error?.code).toBe("OAUTH_FAILED");
  });
});

describe("rename", () => {
  const rename = (name: string, next: string) =>
    call(`/v1/sources/${name}`, { method: "PATCH", cookie: account.cookie, json: { name: next } });

  test("renames a source, keeps it connected and carries its history", async () => {
    await create("rename_from", { kind: "mcp", url: open.mcpUrl });
    db.query(
      "INSERT INTO tool_calls (organization_id, source, tool, ok, duration_ms) VALUES (?, 'rename_from', 'echo', 1, 5)",
    ).run(account.organizationId);
    const response = await rename("rename_from", "Rename To!");
    expect(response.status).toBe(200);
    const { data } = await body<SourceView>(response);
    expect(data).toMatchObject({ name: "rename_to", status: "ok" });
    expect((await call("/v1/sources/rename_from", { cookie: account.cookie })).status).toBe(404);
    expect((await call("/v1/sources/rename_to", { cookie: account.cookie })).status).toBe(200);
    const calls = db
      .query<{ total: number }, [string]>(
        "SELECT COUNT(*) AS total FROM tool_calls WHERE organization_id = ? AND source = 'rename_to'",
      )
      .get(account.organizationId);
    expect(calls?.total).toBe(1);
  });

  test("refuses a name that is already in use or reserved", async () => {
    await create("rename_taken", { kind: "mcp", url: open.mcpUrl });
    const taken = await rename("rename_to", "rename_taken");
    expect(taken.status).toBe(409);
    expect((await body(taken)).error?.code).toBe("ALREADY_EXISTS");
    expect((await rename("rename_to", "summary")).status).toBe(400);
    expect((await call("/v1/sources/rename_to", { cookie: account.cookie })).status).toBe(200);
  });

  test("renaming to the same name changes nothing", async () => {
    const response = await rename("rename_to", "rename_to");
    expect((await body<SourceView>(response)).data.name).toBe("rename_to");
  });

  test("a paused source stays paused after a rename", async () => {
    await call("/v1/sources/rename_taken", { method: "PATCH", cookie: account.cookie, json: { enabled: false } });
    const response = await rename("rename_taken", "rename_paused");
    expect((await body<SourceView>(response)).data).toMatchObject({ name: "rename_paused", enabled: false });
  });
});

describe("additional accounts", () => {
  test("copies the selected Google services without carrying over the account or tokens", async () => {
    const config = { kind: "google", services: ["gmail", "meet"] } as const;
    const original = await create("workspace", config);
    expect(original.status).toBe(201);
    const key = { organizationId: account.organizationId, name: "workspace" };
    updateOAuth(key, {
      google: { scopes: scopesFor(["gmail", "meet"]), email: "personal@example.test" },
      tokens: { access_token: "personal-token", token_type: "Bearer" },
    });
    const added = await call("/v1/sources/workspace/accounts", {
      method: "POST",
      cookie: account.cookie,
      json: { name: "workspace_work" },
    });
    expect(added.status).toBe(201);
    expect((await body<SourceView>(added)).data).toMatchObject({
      name: "workspace_work",
      config,
      status: "needs_auth",
      google: { grantedServices: [], email: null },
    });
    expect(findSource({ ...key, name: "workspace_work" }).data?.oauth.tokens).toBeUndefined();
    expect(findSource(key).data?.oauth.tokens?.access_token).toBe("personal-token");
  });

  test.each([
    ["missing", 404, "SOURCE_NOT_FOUND"],
    ["inline_api", 400, "OAUTH_UNSUPPORTED"],
    ["open_mcp", 400, "OAUTH_UNSUPPORTED"],
  ])("rejects adding an account to %s", async (name, status, code) => {
    const response = await call(`/v1/sources/${name}/accounts`, {
      method: "POST",
      cookie: account.cookie,
      json: { name: "another_account" },
    });
    expect(response.status).toBe(status);
    expect((await body(response)).error?.code).toBe(code);
  });
});

describe("source tools", () => {
  test("lists live tools with schemas, meta and server instructions for connected mcp and openapi sources", async () => {
    const mcp = await call("/v1/sources/open_mcp/tools", { cookie: account.cookie });
    expect(mcp.status).toBe(200);
    const mcpBody = await body<SourceToolsView>(mcp);
    expect(mcpBody.data.meta).toMatchObject({
      protocolVersion: expect.any(String),
      transport: "streamable-http",
      serverName: "fake",
      serverVersion: "1.0.0",
      capabilities: expect.arrayContaining(["tools"]),
    });
    expect(mcpBody.data.instructions).toBe("Always echo clearly.");
    expect(mcpBody.data.tools).toHaveLength(1);
    expect(mcpBody.data.tools[0]).toMatchObject({
      name: "echo",
      fullName: "open_mcp.echo",
      description: expect.any(String),
      inputSchema: expect.any(Object),
    });

    const openapi = await call("/v1/sources/inline_api/tools", { cookie: account.cookie });
    expect(openapi.status).toBe(200);
    const openapiBody = await body<SourceToolsView>(openapi);
    expect(openapiBody.data.meta).toBeNull();
    expect(openapiBody.data.instructions).toBeNull();
    expect(openapiBody.data.tools).toHaveLength(1);
    expect(openapiBody.data.tools[0]?.fullName).toStartWith("inline_api.");
  });

  test("returns an empty list for needs_auth and paused sources", async () => {
    const lockedTools = await body<SourceToolsView>(
      await call("/v1/sources/locked_mcp/tools", { cookie: account.cookie }),
    );
    expect(lockedTools.data).toEqual({ meta: null, instructions: null, tools: [] });

    const pausedTools = await body<SourceToolsView>(
      await call("/v1/sources/rename_paused/tools", { cookie: account.cookie }),
    );
    expect(pausedTools.data).toEqual({ meta: null, instructions: null, tools: [] });
  });

  test("returns 404 when listing tools for an unknown source", async () => {
    const response = await call("/v1/sources/missing/tools", { cookie: account.cookie });
    expect(response.status).toBe(404);
    expect((await body(response)).error?.code).toBe("SOURCE_NOT_FOUND");
  });

  test("calls a connected mcp tool, records activity, and rejects missing or paused tools", async () => {
    const okRes = await call("/v1/sources/open_mcp/tools/echo/call", {
      method: "POST",
      bearer: apiKey,
      json: { args: { text: "hello cli" } },
    });
    expect(okRes.status).toBe(200);
    expect(await body(okRes)).toEqual({ data: "hello cli", error: null });

    const missingTool = await call("/v1/sources/open_mcp/tools/nope/call", {
      method: "POST",
      bearer: apiKey,
      json: { args: {} },
    });
    expect(missingTool.status).toBe(404);
    expect((await body(missingTool)).error?.code).toBe("TOOL_NOT_FOUND");

    const pausedCall = await call("/v1/sources/rename_paused/tools/echo/call", {
      method: "POST",
      bearer: apiKey,
      json: { args: {} },
    });
    expect(pausedCall.status).toBe(502);
    expect((await body(pausedCall)).error?.code).toBe("CONNECTION_FAILED");

    const logged = db
      .query<{ total: number }, [string]>(
        "SELECT COUNT(*) AS total FROM tool_calls WHERE organization_id = ? AND source = 'open_mcp' AND tool = 'echo'",
      )
      .get(account.organizationId);
    expect(logged?.total).toBe(1);
  });
});

describe("secrets for keys and partial updates", () => {
  const patch = (name: string, json: unknown) => call(`/v1/sources/${name}`, { method: "PATCH", bearer: userKey, json });
  const stored = (name: string) => findSource({ organizationId: account.organizationId, name }).data?.config;

  test("user keys see real headers and env while agent keys see them hidden", async () => {
    await create("keyed_mcp", { kind: "mcp", url: open.mcpUrl, headers: { "x-token": "secret" } });
    const restore = withEnv("TOOLWAY_ENABLE_STDIO", true);
    try {
      await create("keyed_cmd", { kind: "stdio", command: "toolway-command-that-does-not-exist", env: { SECRET: "v" } });
    } finally {
      restore();
    }
    const asUser = await body<SourceView[]>(await call("/v1/sources", { bearer: userKey }));
    expect(asUser.data.find((view) => view.name === "keyed_mcp")?.config).toMatchObject({
      headers: { "x-token": "secret" },
    });
    const cmd = await body<SourceView>(await call("/v1/sources/keyed_cmd", { bearer: userKey }));
    expect(cmd.data.config).toMatchObject({ env: { SECRET: "v" } });
    const asAgent = await body<SourceView>(await call("/v1/sources/keyed_cmd", { bearer: apiKey }));
    expect(asAgent.data.config).toMatchObject({ env: { SECRET: "••••••" } });
  });

  test("a full config edited from a GET keeps its secrets", async () => {
    const { data } = await body<SourceView>(await call("/v1/sources/keyed_mcp", { bearer: userKey }));
    const response = await patch("keyed_mcp", { config: { ...data.config, url: `${open.mcpUrl}?v=2` } });
    expect(response.status).toBe(200);
    expect(stored("keyed_mcp")).toMatchObject({ url: `${open.mcpUrl}?v=2`, headers: { "x-token": "secret" } });
  });

  test("a partial config keeps the stored headers and env", async () => {
    const response = await patch("keyed_mcp", { config: { url: open.mcpUrl } });
    expect(response.status).toBe(200);
    expect(stored("keyed_mcp")).toMatchObject({ kind: "mcp", url: open.mcpUrl, headers: { "x-token": "secret" } });
    const restore = withEnv("TOOLWAY_ENABLE_STDIO", true);
    try {
      expect((await patch("keyed_cmd", { config: { args: ["--help"] } })).status).toBe(200);
    } finally {
      restore();
    }
    expect(stored("keyed_cmd")).toMatchObject({ args: ["--help"], env: { SECRET: "v" } });
  });

  test("hidden values keep the stored entries", async () => {
    const response = await patch("keyed_mcp", { config: { headers: { "x-token": "••••••", "x-extra": "1" } } });
    expect(response.status).toBe(200);
    expect(stored("keyed_mcp")).toMatchObject({ headers: { "x-token": "secret", "x-extra": "1" } });
  });
});
