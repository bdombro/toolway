import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const home = mkdtempSync(join(tmpdir(), "toolway-tools-"));
const cliEntry = join(import.meta.dir, "..", "..", "index.ts");

const schema = { type: "object", properties: { doc: { type: "string" } } };
const outputSchema = { type: "object", properties: { url: { type: "string" } } };
const tool = { name: "gdocsmith.export", description: "Export a doc", inputSchema: schema, outputSchema };

let server: Bun.Server<undefined>;
const requests: { path: string; search: URLSearchParams; auth: string | null }[] = [];

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: (request) => {
      const url = new URL(request.url);
      requests.push({ path: url.pathname, search: url.searchParams, auth: request.headers.get("authorization") });
      if (url.pathname === "/v1/tools") return Response.json({ data: [tool], error: null });
      if (url.pathname === "/v1/tools/gdocsmith.export") return Response.json({ data: tool, error: null });
      if (url.pathname.startsWith("/v1/tools/")) {
        return Response.json(
          { data: null, error: { code: "TOOL_NOT_FOUND", status: 404, message: "Tool not found." } },
          { status: 404 },
        );
      }
      return new Response("not found", { status: 404 });
    },
  });
});

afterAll(() => {
  server.stop(true);
});

const runCli = async (args: string[]) => {
  const proc = Bun.spawn(["bun", cliEntry, ...args], {
    env: {
      PATH: process.env.PATH ?? "",
      HOME: home,
      TOOLWAY_HOME: home,
      XDG_CONFIG_HOME: join(home, ".config"),
      TOOLWAY_URL: `http://127.0.0.1:${server.port}`,
      TOOLWAY_API_KEY: "tw_test_key",
      TOOLWAY_SKIP_KEYCHAIN: "1",
      NO_COLOR: "1",
    },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const [exitCode, stdout, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  return { exitCode, stdout, stderr };
};

describe("tools command", () => {
  test("search and list query tools, passing --schemas as schemas=true", async () => {
    const searched = await runCli(["tools", "search", "export", "--schemas", "--json"]);
    expect(searched.exitCode).toBe(0);
    expect(JSON.parse(searched.stdout)).toEqual([tool]);
    const searchRequest = requests.at(-1);
    expect(searchRequest?.search.get("query")).toBe("export");
    expect(searchRequest?.search.get("schemas")).toBe("true");
    expect(searchRequest?.auth).toBe("Bearer tw_test_key");

    const listed = await runCli(["tools", "list"]);
    expect(listed.exitCode).toBe(0);
    expect(listed.stdout).toContain("gdocsmith.export");
    expect(listed.stdout).toContain("Export a doc");
    expect(requests.at(-1)?.search.has("schemas")).toBe(false);
  });

  test("get prints the description and schemas", async () => {
    const human = await runCli(["tools", "get", "gdocsmith.export"]);
    expect(human.exitCode).toBe(0);
    expect(human.stdout).toContain("description: Export a doc");
    expect(human.stdout).toContain(JSON.stringify(schema, null, 2));
    expect(human.stdout).toContain(`outputSchema:\n${JSON.stringify(outputSchema, null, 2)}`);

    const json = await runCli(["tools", "get", "gdocsmith.export", "--json"]);
    expect(json.exitCode).toBe(0);
    expect(JSON.parse(json.stdout)).toEqual(tool);
  });

  test("returns API errors and usage errors", async () => {
    const missing = await runCli(["tools", "get", "gdocsmith.nope", "--json"]);
    expect(missing.exitCode).toBe(1);
    expect(JSON.parse(missing.stdout)).toEqual({ error: { code: "TOOL_NOT_FOUND", message: "Tool not found." } });

    const usage = await runCli(["tools", "get", "gdocsmith"]);
    expect(usage.exitCode).toBe(2);
  });
});
