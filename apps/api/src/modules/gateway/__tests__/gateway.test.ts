import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Client } from "@modelcontextprotocol/client";
import type { SourceToolsView } from "@toolway/shared";
import { env } from "@/config/env";
import { db } from "@/db/connection";
import { PINNED_TRUNCATED } from "@/modules/context/constants/context.constants";
import { GATEWAY_PINNED_MAX_CHARS } from "@/modules/gateway/constants/gateway.constants";
import {
  connectGateway,
  OPENAPI_BULK_COUNT,
  openApiSpec,
  startMcpUpstream,
  startOpenApiUpstream,
  textOf,
} from "../../../../test/gateway-helpers";
import { body, call, createApiKey, resetDatabase, signUp, type TestAccount } from "../../../../test/helpers";

const mcpUpstream = startMcpUpstream();
const openApiUpstream = startOpenApiUpstream();
const previousAllowPrivate = env.TOOLWAY_ALLOW_PRIVATE_URLS;

let account: TestAccount;
let apiKey: { id: string; key: string };
let gateway: Client;

const createSource = async (name: string, config: Record<string, unknown>) => {
  const response = await call("/v1/sources", { method: "POST", cookie: account.cookie, json: { name, config } });
  expect(response.status).toBe(201);
  return body<{ status: string }>(response);
};

const callGateway = async (name: string, args: Record<string, unknown> = {}) => {
  const result = await gateway.callTool({ name, arguments: args });
  const text = textOf(result);
  return { isError: result.isError === true, text, json: () => JSON.parse(text) as unknown };
};

beforeAll(async () => {
  env.TOOLWAY_ALLOW_PRIVATE_URLS = true;
  resetDatabase();
  account = await signUp("Gateway");
  apiKey = await createApiKey(account, "gateway");
  const shop = await createSource("shop", {
    kind: "openapi",
    spec: JSON.stringify(openApiSpec()),
    baseUrl: openApiUpstream.url(""),
  });
  expect(shop.data.status).toBe("ok");
  const remote = await createSource("remote", { kind: "mcp", url: mcpUpstream.url("/mcp") });
  expect(remote.data.status).toBe("ok");
  gateway = await connectGateway(apiKey.key);
});

afterAll(async () => {
  await gateway.close();
  env.TOOLWAY_ALLOW_PRIVATE_URLS = previousAllowPrivate;
  mcpUpstream.server.stop(true);
  openApiUpstream.server.stop(true);
});

describe("gateway route", () => {
  test("rejects requests without credentials", async () => {
    const response = await call("/v1/mcp", { method: "POST", json: { jsonrpc: "2.0", id: 1, method: "tools/list" } });
    expect(response.status).toBe(401);
  });

  test("discovers the gateway tools and instructions over MCP 2026-07-28", async () => {
    expect(gateway.getProtocolEra()).toBe("modern");
    expect(gateway.getNegotiatedProtocolVersion()).toBe("2026-07-28");
    const { tools } = await gateway.listTools();
    expect(tools.map((tool) => tool.name)).toEqual([
      "list_connections",
      "search_tools",
      "get_server_instructions",
      "call_tool",
      "execute",
      "search_context",
      "read_memory",
      "write_memory",
      "import_memory",
      "read_skill",
      "read_skill_file",
      "write_skill",
      "write_skill_file",
    ]);
    const instructions = gateway.getInstructions();
    expect(instructions).toContain("Toolway aggregates every account");
    expect(instructions).toContain("Write skills with write_skill");
    expect(instructions).toMatch(/list_connections.*search_tools.*get_server_instructions.*input schema.*resources/s);
    expect(instructions).not.toContain("example://echo");
  });

  test("accepts MCP 2025-11-25 on the same endpoint", async () => {
    const legacy = await connectGateway(apiKey.key, "legacy");
    try {
      expect(legacy.getProtocolEra()).toBe("legacy");
      expect(legacy.getNegotiatedProtocolVersion()).toBe("2025-11-25");
      expect(legacy.getInstructions()).toContain("Toolway aggregates every account");
      const result = await legacy.callTool({ name: "list_connections" });
      expect(result.isError).not.toBe(true);
      expect(textOf(result)).toContain('"name": "remote"');
    } finally {
      await legacy.close();
    }
  });

  test("isolates modern tool calls by the request's bearer key", async () => {
    const otherAccount = await signUp("Other gateway organization");
    const otherKey = await createApiKey(otherAccount);
    const otherGateway = await connectGateway(otherKey.key);
    try {
      const [owner, other] = await Promise.all([
        gateway.callTool({ name: "list_connections" }),
        otherGateway.callTool({ name: "list_connections" }),
      ]);
      expect(textOf(owner)).toContain('"name": "remote"');
      expect(JSON.parse(textOf(other))).toEqual([]);
    } finally {
      await otherGateway.close();
    }
  });
});

describe("list_connections", () => {
  test("lists sources with redacted config", async () => {
    const result = await callGateway("list_connections");
    expect(result.isError).toBe(false);
    const views = result.json() as { name: string; status: string }[];
    expect(views.map((view) => view.name).sort()).toEqual(["remote", "shop"]);
    expect(views.every((view) => view.status === "ok")).toBe(true);
  });
});

describe("search_tools", () => {
  test("lists every tool with summaries when the query is empty", async () => {
    const tools = (await callGateway("search_tools")).json() as { name: string; inputSchema?: unknown }[];
    expect(tools).toHaveLength(6 + OPENAPI_BULK_COUNT + 8);
    expect(tools.every((tool) => tool.inputSchema === undefined)).toBe(true);
  });

  test("ranks matches and returns full schemas for few results", async () => {
    const tools = (await callGateway("search_tools", { query: "echo arguments" })).json() as {
      name: string;
      description: string;
      inputSchema?: unknown;
      outputSchema?: unknown;
    }[];
    expect(tools[0]).toMatchObject({ name: "remote.echo", description: "Echo the arguments back" });
    expect(tools[0]?.inputSchema).toBeDefined();
    const structured = tools.find((tool) => tool.name === "remote.structured");
    expect(structured?.outputSchema).toBeUndefined();
    const structuredOnly = (
      await callGateway("search_tools", { query: "structured content" })
    ).json() as { name: string; outputSchema?: unknown }[];
    expect(structuredOnly[0]).toMatchObject({
      name: "remote.structured",
      outputSchema: {
        type: "object",
        properties: { value: { type: "number" } },
        required: ["value"],
      },
    });
  });

  test("truncates descriptions when many tools match", async () => {
    const tools = (await callGateway("search_tools", { query: "bulk widget" })).json() as {
      description: string;
      inputSchema?: unknown;
    }[];
    expect(tools).toHaveLength(OPENAPI_BULK_COUNT);
    expect(tools.every((tool) => tool.description.length === 160 && tool.inputSchema === undefined)).toBe(true);
  });

  test("filters by source and limit", async () => {
    const tools = (await callGateway("search_tools", { source: "remote", limit: 2 })).json() as { name: string }[];
    expect(tools.map((tool) => tool.name)).toEqual(["remote.echo", "remote.structured"]);
    const none = (await callGateway("search_tools", { query: "zzz-nothing" })).json();
    expect(none).toEqual([]);
  });

  test("returns upstream output schemas from REST tool discovery", async () => {
    const search = await body<{ name: string; outputSchema?: Record<string, unknown> }[]>(
      await call("/v1/tools?source=remote&schemas=true", { bearer: apiKey.key }),
    );
    expect(search.data.find((tool) => tool.name === "remote.structured")?.outputSchema).toEqual({
      type: "object",
      properties: { value: { type: "number" } },
      required: ["value"],
    });

    const detail = await body<{ name: string; outputSchema?: Record<string, unknown> }>(
      await call("/v1/tools/remote.structured", { bearer: apiKey.key }),
    );
    expect(detail.data.outputSchema).toEqual(search.data.find((tool) => tool.name === "remote.structured")?.outputSchema);

    const source = await body<SourceToolsView>(
      await call("/v1/sources/remote/tools", { bearer: apiKey.key }),
    );
    expect(source.data.tools.find((tool) => tool.name === "structured")?.outputSchema).toEqual(
      detail.data.outputSchema,
    );
  });
});

describe("get_server_instructions", () => {
  test("returns only the selected source's instructions and records the discovery call", async () => {
    const result = await callGateway("get_server_instructions", { source: "remote" });
    expect(result.isError).toBe(false);
    expect(result.json()).toEqual({ source: "remote", instructions: "Read example://echo before using echo." });
    const row = db
      .query<{ ok: number }, [string]>(
        "SELECT ok FROM tool_calls WHERE organization_id = ? AND source = 'toolway' AND tool = 'get_server_instructions'",
      )
      .get(account.organizationId);
    expect(row?.ok).toBe(1);
  });

  test("distinguishes a source without instructions from a missing source", async () => {
    const empty = await callGateway("get_server_instructions", { source: "shop" });
    expect(empty.isError).toBe(false);
    expect(empty.json()).toEqual({ source: "shop", instructions: null });
    const missing = await callGateway("get_server_instructions", { source: "missing" });
    expect(missing.isError).toBe(true);
    expect(missing.json()).toMatchObject({ error: { code: "SOURCE_NOT_FOUND" } });
  });
});

describe("call_tool", () => {
  test("calls a tool and records the activity", async () => {
    const result = await callGateway("call_tool", { name: "remote.echo", args: { hello: "world" } });
    expect(result.isError).toBe(false);
    expect(result.json()).toEqual({ hello: "world" });
    const row = db
      .query<{ ok: number; api_key_id: string | null }, [string]>(
        "SELECT ok, api_key_id FROM tool_calls WHERE organization_id = ? AND tool = 'echo' LIMIT 1",
      )
      .get(account.organizationId);
    expect(row).toEqual({ ok: 1, api_key_id: apiKey.id });
  });

  test("calls a tool without args", async () => {
    const result = await callGateway("call_tool", { name: "shop.getText" });
    expect(result.text).toBe("plain body");
  });

  test("returns tool failures as errors", async () => {
    const failed = await callGateway("call_tool", { name: "remote.failing" });
    expect(failed.isError).toBe(true);
    expect(failed.json()).toMatchObject({ error: { code: "TOOL_FAILED", message: "upstream exploded" } });
  });

  test("returns an error for an unknown tool", async () => {
    const missing = await callGateway("call_tool", { name: "remote.nope" });
    expect(missing.isError).toBe(true);
    expect(missing.json()).toMatchObject({ error: { code: "TOOL_NOT_FOUND" } });
  });
});

describe("execute", () => {
  test("chains tools across sources", async () => {
    const result = await callGateway("execute", {
      code: `
        const echoed = await tools.remote.echo({ n: 2 });
        const fetched = await tools.shop.getItem({ id: "x" });
        console.log("done");
        return { n: echoed.data.n, path: fetched.data.path };
      `,
    });
    expect(result.isError).toBe(false);
    expect(result.json()).toEqual({ result: { n: 2, path: "/items/x" }, logs: ["done"] });
  });

  test("returns sandbox failures as errors", async () => {
    const result = await callGateway("execute", { code: "throw new Error('nope');" });
    expect(result.isError).toBe(true);
    expect(result.json()).toMatchObject({ error: { code: "EXECUTE_FAILED", message: "Error: nope" } });
  });
});

describe("context tools", () => {
  test("writes, reads and searches a memory", async () => {
    const written = await callGateway("write_memory", {
      slug: "gateway-fact",
      body: "The gateway answers zebra questions.",
      name: "Gateway fact",
    });
    expect(written.isError).toBe(false);
    const read = await callGateway("read_memory", { slug: "gateway-fact" });
    expect(read.text).toContain("zebra");
    const found = await callGateway("search_context", { query: "zebra" });
    expect(found.text).toContain("gateway-fact");
  });

  test("hints at similar memories when creating a new slug", async () => {
    const written = await callGateway("write_memory", {
      slug: "gateway-fact-two",
      body: "Another one.",
      name: "Gateway fact",
    });
    expect(written.json()).toMatchObject({
      slug: "gateway-fact-two",
      similar: [{ slug: "gateway-fact", name: "Gateway fact" }],
    });
    expect(written.text).toContain("instead of keeping a duplicate");
  });

  test("imports memories in bulk with per item results", async () => {
    const result = await callGateway("import_memory", {
      items: [
        { slug: "bulk-otter", name: "Bulk otter", body: "otter", type: "reference" },
        { slug: "gateway-fact", body: "The gateway answers zebra questions." },
        { slug: "NOT VALID", body: "x" },
      ],
    });
    expect(result.isError).toBe(false);
    expect(result.json()).toMatchObject({ created: 1, updated: 0, skipped: 1, failed: 1 });
    const read = await callGateway("read_memory", { slug: "bulk-otter" });
    expect(read.json()).toMatchObject({ type: "reference", body: "otter" });
    const empty = await callGateway("import_memory", { items: [] });
    expect(empty.isError).toBe(true);
    const row = db
      .query<{ total: number }, [string]>(
        "SELECT COUNT(*) AS total FROM tool_calls WHERE organization_id = ? AND source = 'memories' AND tool = 'import_memory'",
      )
      .get(account.organizationId);
    expect(row?.total).toBe(1);
  });

  test("writes skills and skill files", async () => {
    const skill = await callGateway("write_skill", { slug: "gateway-skill", body: "# Steps", description: "Ship it" });
    expect(skill.isError).toBe(false);
    expect(skill.json()).toMatchObject({ slug: "gateway-skill", name: "gateway-skill", body: "# Steps" });
    const file = await callGateway("write_skill_file", { slug: "gateway-skill", path: "refs/a.md", content: "hi" });
    expect(file.json()).toMatchObject({ files: [{ path: "refs/a.md", size: 2 }] });
    const read = await callGateway("read_skill_file", { slug: "gateway-skill", path: "refs/a.md" });
    expect(read.json()).toEqual({ path: "refs/a.md", content: "hi" });
    const escaped = await callGateway("write_skill_file", { slug: "gateway-skill", path: "../x.md", content: "" });
    expect(escaped.isError).toBe(true);
    const absolute = await callGateway("write_skill_file", { slug: "gateway-skill", path: "/etc/x", content: "" });
    expect(absolute.isError).toBe(true);
    const missing = await callGateway("write_skill_file", { slug: "ghost-skill", path: "a.md", content: "" });
    expect(missing.json()).toMatchObject({ error: { code: "SKILL_NOT_FOUND" } });
    const row = db
      .query<{ total: number }, [string]>(
        "SELECT COUNT(*) AS total FROM tool_calls WHERE organization_id = ? AND source = 'skills' AND tool = 'gateway-skill'",
      )
      .get(account.organizationId);
    expect(row?.total).toBe(3);
  });

  test("reports missing skills and skill files", async () => {
    const skill = await callGateway("read_skill", { slug: "no-such-skill" });
    expect(skill.isError).toBe(true);
    const file = await callGateway("read_skill_file", { slug: "no-such-skill", path: "a.md" });
    expect(file.isError).toBe(true);
  });
});

describe("instructions", () => {
  test("caps golden rules and points to search_context for the rest", async () => {
    const response = await call("/v1/memories/import", {
      method: "POST",
      cookie: account.cookie,
      json: {
        memories: Array.from({ length: 120 }, (_, index) => ({
          slug: `golden-${index}`,
          name: `Golden rule number ${index}`,
          description: "d".repeat(300),
          type: "feedback",
          body: "x",
          pinned: true,
        })),
      },
    });
    expect(response.status).toBe(200);
    const client = await connectGateway(apiKey.key);
    const instructions = client.getInstructions() ?? "";
    const workflow = gateway.getInstructions() ?? "";
    expect(instructions.startsWith(`${workflow}\n\n`)).toBe(true);
    expect(instructions.length - workflow.length - 2).toBeLessThanOrEqual(GATEWAY_PINNED_MAX_CHARS);
    expect(instructions).toContain("- Golden rule number 0 (golden-0)");
    expect(instructions).not.toContain("ddd");
    expect(instructions.endsWith(PINNED_TRUNCATED)).toBe(true);
    await client.close();
  });
});
