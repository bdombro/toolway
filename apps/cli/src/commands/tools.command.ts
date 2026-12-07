import { parseArgs } from "node:util";
import { attemptSync, fail, ok, type Result } from "@toolway/shared";
import type { CommandRunner } from "@/constants/commands.constants";
import { printJson, wantsJson } from "@/lib/json-output";
import { type NounVerbs, runNoun } from "@/lib/noun";
import { renderDetail, renderTable } from "@/lib/table";
import { resolveConnection } from "@/services/config.service";
import { callApi } from "@/services/toolway-api.service";

const SEARCH_USAGE = "Usage: toolway tools search|list [query] [--schemas] [--json]";
const GET_USAGE = "Usage: toolway tools get <source.tool> [--json]";

/** One tool returned by the tools API. */
interface ToolView {
  /** Qualified `source.tool` name. */
  name: string;
  /** Tool description, possibly shortened in large search results. */
  description: string;
  /** JSON Schema for the tool's arguments; absent when the search result is shortened. */
  inputSchema?: unknown;
  /** JSON Schema for structured output; absent when the source does not declare one. */
  outputSchema?: unknown;
}

const parseFlags = (args: string[]) =>
  attemptSync(
    () =>
      parseArgs({
        args,
        allowPositionals: true,
        options: { json: { type: "boolean" }, schemas: { type: "boolean" } },
      }),
    "USAGE",
  );

const search: CommandRunner = async (args) => {
  const flags = parseFlags(args);
  if (flags.error) return fail("USAGE", SEARCH_USAGE);
  const params = new URLSearchParams();
  const query = flags.data.positionals.join(" ").trim();
  if (query) params.set("query", query);
  if (flags.data.values.schemas) params.set("schemas", "true");

  const connection = resolveConnection();
  if (connection.error) return connection;
  const qs = params.toString();
  const tools = await callApi<ToolView[]>(connection.data, "GET", `/tools${qs ? `?${qs}` : ""}`);
  if (tools.error) return tools;

  if (wantsJson(args)) printJson(tools.data);
  else
    process.stdout.write(
      `${renderTable(
        [
          { key: "name", label: "NAME" },
          { key: "description", label: "DESCRIPTION" },
        ],
        tools.data as unknown as Record<string, unknown>[],
      )}\n`,
    );
  return ok(null);
};

const get: CommandRunner = async (args): Promise<Result<null>> => {
  const flags = parseFlags(args);
  if (flags.error) return fail("USAGE", GET_USAGE);
  const [target, ...rest] = flags.data.positionals;
  if (!target || rest.length || !/^[^.]+\..+$/.test(target)) return fail("USAGE", GET_USAGE);

  const connection = resolveConnection();
  if (connection.error) return connection;
  const tool = await callApi<ToolView>(connection.data, "GET", `/tools/${encodeURIComponent(target)}`);
  if (tool.error) return tool;

  if (wantsJson(args)) {
    printJson(tool.data);
    return ok(null);
  }
  process.stdout.write(`${renderDetail({ name: tool.data.name, description: tool.data.description })}\n`);
  process.stdout.write(`inputSchema:\n${JSON.stringify(tool.data.inputSchema ?? {}, null, 2)}\n`);
  if (tool.data.outputSchema) {
    process.stdout.write(`outputSchema:\n${JSON.stringify(tool.data.outputSchema, null, 2)}\n`);
  }
  return ok(null);
};

const verbs: NounVerbs = { search, list: search, get };

export const toolsCommand: CommandRunner = (args) => runNoun("tools", verbs, args);
