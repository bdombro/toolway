import { afterAll, beforeAll, expect, setSystemTime, spyOn, test } from "bun:test";
import { fail, ok } from "@toolway/shared";
import * as openapiClient from "@/modules/connectors/clients/openapi.client";
import {
  connectSource,
  disconnectSource,
  findTool,
  getServerInstructions,
  listLiveTools,
  listSourceTools,
} from "@/modules/connectors/services/connection.service";
import { SOURCE_RETRY_COOLDOWN_MS } from "@/modules/gateway/constants/gateway.constants";
import { findSource, updateEnabled, upsertSource } from "@/modules/sources/repositories/source.repository";
import { signUp, type TestAccount } from "../../../../../test/helpers";
import { closedUrl, type FakeMcpServer, INLINE_SPEC, startFakeMcp, withEnv } from "../../../../../test/sources-helpers";

let account: TestAccount;
let server: FakeMcpServer;
let locked: FakeMcpServer;
let restore: () => void;

const key = (name: string) => ({ organizationId: account.organizationId, name });

beforeAll(async () => {
  restore = withEnv("TOOLWAY_ALLOW_PRIVATE_URLS", true);
  account = await signUp("Connections");
  server = startFakeMcp();
  locked = startFakeMcp({ requireToken: true });
  upsertSource(account.organizationId, { name: "remote", config: { kind: "mcp", url: server.mcpUrl, headers: {} } });
  upsertSource(account.organizationId, {
    name: "api",
    config: { kind: "openapi", spec: INLINE_SPEC, baseUrl: null, headers: {}, query: {} },
  });
  upsertSource(account.organizationId, { name: "locked", config: { kind: "mcp", url: locked.mcpUrl, headers: {} } });
  upsertSource(account.organizationId, { name: "off", config: { kind: "mcp", url: closedUrl(), headers: {} } });
  updateEnabled(key("off"), false);
});

afterAll(() => {
  restore();
  server.stop();
  locked.stop();
});

test("lists tools of enabled sources, connecting lazily and skipping sources that need auth", async () => {
  const first = await connectSource(key("locked"));
  expect(first.error?.code).toBe("NEEDS_AUTH");
  const tools = await listLiveTools(account.organizationId);
  expect(tools.data?.map((tool) => `${tool.source}.${tool.name}`).sort()).toEqual(["api.ping", "remote.echo"]);
  const again = await listLiveTools(account.organizationId);
  expect(again.data).toHaveLength(2);
});

test("instruction discovery reports unavailable sources without attempting to connect", async () => {
  expect((await getServerInstructions(key("off"))).error?.message).toContain("paused");
  expect(findSource(key("off")).data?.status).not.toBe("error");
  expect((await getServerInstructions(key("locked"))).error?.code).toBe("NEEDS_AUTH");
});

test("finds a live tool and calls it", async () => {
  const tool = await findTool(account.organizationId, "remote.echo");
  expect(tool.data?.name).toBe("echo");
  const result = await tool.data?.call({ text: "oi" });
  expect(result?.data).toBe("oi");
});

test("connects on demand when the tool source is not live", async () => {
  await disconnectSource(key("api"));
  const tool = await findTool(account.organizationId, "api.ping");
  expect(tool.data?.source).toBe("api");
});

test("rejects names without a source prefix", async () => {
  const missingPrefix = await findTool(account.organizationId, "echo");
  expect(missingPrefix.error).toMatchObject({ code: "TOOL_NOT_FOUND", message: 'Use the full source.tool name (got "echo").' });
  expect((await findTool(account.organizationId, ".echo")).error?.code).toBe("TOOL_NOT_FOUND");
});

test("reports unknown tools on a live source", async () => {
  const result = await findTool(account.organizationId, "remote.missing");
  expect(result.error).toMatchObject({
    code: "TOOL_NOT_FOUND",
    message: 'Tool "remote.missing" not found. Use search_tools.',
  });
});

test("lists connector details after opening a fresh connection to a saved source", async () => {
  upsertSource(account.organizationId, {
    name: "fresh",
    config: { kind: "mcp", url: server.mcpUrl, headers: {} },
  });
  try {
    const result = await listSourceTools(key("fresh"));
    expect(result.data).toMatchObject({
      meta: { transport: "streamable-http" },
      tools: [{ fullName: "fresh.echo" }],
    });
  } finally {
    await disconnectSource(key("fresh"));
    updateEnabled(key("fresh"), false);
  }
});

test("lists no tools when opening a saved source fails", async () => {
  upsertSource(account.organizationId, {
    name: "unreachable",
    config: { kind: "mcp", url: closedUrl(), headers: {} },
  });
  const result = await listSourceTools(key("unreachable"));
  expect(result.data).toEqual({ meta: null, instructions: null, tools: [] });
  expect((await getServerInstructions(key("unreachable"))).error?.code).toBe("CONNECTION_FAILED");
});

test("fails when the source cannot connect", async () => {
  expect((await findTool(account.organizationId, "ghost.tool")).error?.code).toBe("SOURCE_NOT_FOUND");
  expect((await findTool(account.organizationId, "off.tool")).error?.code).toBe("CONNECTION_FAILED");
});

test("ignores errors while closing a connection", async () => {
  const spy = spyOn(openapiClient, "connectOpenApi").mockImplementation(async () =>
    ok({ tools: [], close: () => Promise.reject(new Error("close failed")) }),
  );
  try {
    expect((await connectSource(key("api"))).error).toBeNull();
    await disconnectSource(key("api"));
  } finally {
    spy.mockRestore();
  }
});

test("skips errored sources during the retry cooldown and retries them after it", async () => {
  upsertSource(account.organizationId, {
    name: "flaky",
    config: { kind: "openapi", spec: INLINE_SPEC, baseUrl: null, headers: {}, query: {} },
  });
  let healthy = false;
  let flakyConnects = 0;
  const spy = spyOn(openapiClient, "connectOpenApi").mockImplementation(async (source) => {
    if (source.name !== "flaky") return ok({ tools: [], close: async () => {} });
    flakyConnects++;
    if (!healthy) return fail("CONNECTION_FAILED", "upstream down");
    const call = async () => ok("pong");
    return ok({ tools: [{ name: "ping", source: "flaky", description: "", inputSchema: {}, call }], close: async () => {} });
  });
  try {
    expect((await connectSource(key("flaky"))).error?.code).toBe("CONNECTION_FAILED");
    expect(findSource(key("flaky")).data?.status).toBe("error");
    expect(flakyConnects).toBe(1);

    healthy = true;
    const cooling = await listLiveTools(account.organizationId);
    expect(flakyConnects).toBe(1);
    expect(cooling.data?.some((tool) => tool.source === "flaky")).toBe(false);

    setSystemTime(new Date(Date.now() + SOURCE_RETRY_COOLDOWN_MS + 1_000));
    const retried = await listLiveTools(account.organizationId);
    expect(flakyConnects).toBe(2);
    expect(retried.data?.some((tool) => tool.source === "flaky" && tool.name === "ping")).toBe(true);
    expect(findSource(key("flaky")).data?.status).toBe("ok");
  } finally {
    setSystemTime();
    spy.mockRestore();
    await disconnectSource(key("flaky"));
    updateEnabled(key("flaky"), false);
  }
});

test("connects explicitly even while an errored source is cooling down", async () => {
  upsertSource(account.organizationId, {
    name: "retry-now",
    config: { kind: "openapi", spec: INLINE_SPEC, baseUrl: null, headers: {}, query: {} },
  });
  let healthy = false;
  const spy = spyOn(openapiClient, "connectOpenApi").mockImplementation(async () =>
    healthy ? ok({ tools: [], close: async () => {} }) : fail("CONNECTION_FAILED", "upstream down"),
  );
  try {
    await connectSource(key("retry-now"));
    expect(findSource(key("retry-now")).data?.status).toBe("error");
    healthy = true;
    expect((await connectSource(key("retry-now"))).error).toBeNull();
    expect(findSource(key("retry-now")).data?.status).toBe("ok");
  } finally {
    spy.mockRestore();
    await disconnectSource(key("retry-now"));
    updateEnabled(key("retry-now"), false);
  }
});
