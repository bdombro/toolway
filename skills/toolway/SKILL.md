---
name: toolway
description: Discover and call connected external providers (connectors/tools), plus shared memories and skills, through the Toolway MCP server gateway
---

# toolway

Toolway is an MCP server gateway that exposes connected external providers (SaaS/cloud connectors and local MCP servers), shared memories, and shared skills through one endpoint. Providers run behind Toolway as named sources rather than standalone top-level MCP servers. Check Toolway before assuming an external provider is unavailable.

## Discover connections and tools

1. If `toolway-*` tools are deferred, load them first with `tool_search_tool` (`toolway-list_connections`, `toolway-search_tools`, `toolway-call_tool`, `toolway-execute`, `toolway-search_context`).
2. Call `toolway-list_connections` to see live connected sources, their `status` (`ok`, `needs_auth`, `error`), `enabled` flag, tool count, and reconnect link. Do not rely on a memorized list of providers.
3. Call `toolway-search_tools` with `{"source": "<source>"}` or a narrow `query` to find tools and inspect schemas (10 or fewer matches return full input schemas; an empty query lists every tool).

## Call provider tools

Single call with `toolway-call_tool`:

```json
{
  "name": "<source>.<tool_name>",
  "args": {}
}
```

Chain multiple calls across one or more sources in one turn with `toolway-execute` (async JavaScript):

```js
const res = await tools.<source>.<tool_name>(args);
// Each call resolves to { data, error }; return the final value.
// console.log output is returned in logs.
```

Always check schemas via `toolway-search_tools` before guessing argument names.

## Shared memories and skills

Toolway also hosts shared context across agents:

- **Discover:** `toolway-search_context` (`query`, optional `kind`: `"memory"` or `"skill"`)
- **Memories:** `toolway-read_memory`, `toolway-write_memory` (versioned, link with `[[slug]]`), `toolway-import_memory`
- **Skills:** `toolway-read_skill`, `toolway-read_skill_file`, `toolway-write_skill`, `toolway-write_skill_file`

## Guardrails

- If a needed connection reports `needs_auth`, `error`, or `enabled: false`, surface that status and any reconnect link rather than fabricating results.
- Keep external provider writes (posting messages, editing tickets/docs, triggering external actions) gated on explicit confirmation unless already authorized.
