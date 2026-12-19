export const GATEWAY_INFO = {
  /** Server name announced to MCP clients. */
  name: "toolway",
  /** Server version announced to MCP clients. */
  version: "0.6.12",
};

export const SEARCH_DETAIL_LIMIT = 10;

/** Sent at MCP initialization, before the agent selects a provider. */
export const GATEWAY_INSTRUCTIONS = `Toolway aggregates every account the user connected and the user's memories and skills. Providers are named sources behind Toolway. Check Toolway before assuming a provider is unavailable. If your host defers tools, use its tool search to load the Toolway tools you need.

Before calling any provider tool, including each tool in an execute script, complete these steps. Reuse information already in the current context.
1. Use list_connections to check live sources. If the source is disabled, needs_auth or in error, report its status and any reconnect link. For needs_auth, ask the user to reconnect in the Toolway dashboard.
2. Use search_tools with a source or query to select a source.tool. An empty query lists all tools.
3. Read get_server_instructions({source}) for each selected source. Null instructions mean the source provides none.
4. Read the tool's full description and input schema. If you only have a preview, narrow search_tools by source and tool name to ${SEARCH_DETAIL_LIMIT} or fewer results. Never guess arguments.
5. Read applicable resources referenced by the server instructions or tool description using the source's resource reader. Check the reader's schema first. If required guidance is unavailable, report it rather than proceeding.

Use call_tool({name: "source.tool", args: {...}}) for a single call. To chain calls in execute, use await tools.source.tool(args), check {data, error} and return the final result. Confirm external writes with the user unless already authorized.

Before acting on a topic, use search_context, then read_memory or read_skill and read_skill_file for details. Save new facts with write_memory (import_memory for batches). When asked to remember something, call write_memory right away. Write skills with write_skill and write_skill_file, never in local folders. Never use the agent's native or local memory files. The user's golden rules always apply.`;

/** Budget pinned rules separately so edits to the workflow cannot displace them. */
export const GATEWAY_PINNED_MAX_CHARS = 1_250;

export const SEARCH_DEFAULT_LIMIT = 25;

export const SEARCH_PREVIEW_LENGTH = 160;

export const EXECUTE_SYNC_TIMEOUT_MS = 5_000;

export const EXECUTE_TIMEOUT_MS = 120_000;

/** Minimum cooldown in milliseconds between manual source reconnect retries. */
export const SOURCE_RETRY_COOLDOWN_MS = 60_000;

export const TOOL_DESCRIPTIONS = {
  listConnections: "List every connected source with status, tool count and the link to reconnect it.",
  searchTools:
    `Search tools across all connected sources. Returns full input schemas when ${SEARCH_DETAIL_LIMIT} or fewer match. An empty query lists every tool.`,
  getServerInstructions:
    "Read one source's MCP server instructions before using its tools. Pass the source name, not source.tool. Instructions are null if none were supplied.",
  callTool: "Call one tool by its full name (source.tool) with arguments.",
  execute:
    "Run an async JavaScript snippet that chains tools across sources. Each tool is `tools.<source>.<tool>(args)` and resolves to `{ data, error }`. `return` the final value; console.log output comes back in logs. Use search_tools first to learn the schemas.",
  searchContext:
    "Full-text search across the user's memories and skills. Returns slug, name, description and a snippet, best match first.",
  readMemory: "Read one memory by slug, with its body, links and backlinks.",
  writeMemory:
    "Create or update a memory by slug. Call it right away whenever the user asks to remember, note or save something, or states a lasting preference, rule or decision; do not just acknowledge it. Updating keeps the previous content as a version. Link other memories with [[slug]] in the body.",
  readSkill: "Read one skill by slug: its full instructions and the list of extra files.",
  readSkillFile: "Read one extra file of a skill by its path.",
  importMemory:
    "Create or update up to 200 memories in one call; each item works like write_memory. Items whose body is unchanged are skipped, and a failing item does not stop the others.",
  writeSkill:
    "Create or update a skill by slug. Call it when the user asks to save a reusable procedure or workflow. body is the full SKILL.md instructions; extra files go through write_skill_file.",
  writeSkillFile: "Create or replace one extra file of an existing skill by its relative path.",
};
