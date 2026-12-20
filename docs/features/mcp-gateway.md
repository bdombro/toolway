# MCP gateway

Agents connect to one MCP endpoint, `<TOOLWAY_URL>/v1/mcp`, with `Authorization: Bearer tw_...`. They don't see each upstream connector as its own MCP server. They get a small fixed set of meta-tools for finding and calling connector tools, plus tools for memories and skills. Scripts can call the same tools without MCP; see [http-api.md](http-api.md).

## Tools

| Tool | Inputs | What it does |
| --- | --- | --- |
| `list_connections` | none | Every connected source with status, tool count and its reconnect link. Config is redacted |
| `search_tools` | `query?`, `source?`, `limit?` | Searches tools across connected sources. Default limit 25. Returns full input schemas and any declared output schemas when 10 or fewer match; an empty query lists everything |
| `get_server_instructions` | `source` | Returns `{source, instructions}` for one source. `instructions` is `null` if the source supplied none. Missing, paused or unavailable sources return an error |
| `call_tool` | `name`, `args?` | Calls one tool by full name, `source.tool` |
| `execute` | `code` | Runs async JavaScript that chains tools |
| `search_context` | `query`, `kind?`, `limit?` | Full-text search over memories and enabled skills. See [context-and-briefs.md](context-and-briefs.md) |
| `read_memory`, `write_memory`, `import_memory` | | See [memories.md](memories.md) |
| `read_skill`, `read_skill_file`, `write_skill`, `write_skill_file` | | See [skills.md](skills.md) |

All gateway tools are always registered.

## Tool names

Connector tools are named `source.tool`, where `source` is the connection's name. Source names are normalized to lowercase `a-z0-9_` ("My Linear" becomes `my_linear`), and `summary`, `import` and `reconnect` are reserved. Calling a tool on a disabled source fails as paused.

## Discovery instructions

The gateway serves MCP `2026-07-28` over Streamable HTTP. Modern clients receive Toolway's workflow via `server/discover` and send their protocol metadata with each request. MCP `2025-11-25` clients use `initialize` on the same endpoint. Reconnect after an update to fetch current instructions.

Before `call_tool` or `execute`, agents should check `list_connections`, select tools with `search_tools`, then read each selected source's `get_server_instructions` result, the full tool descriptions and schemas, and any applicable resources. Agents can reuse information already in context. The gateway gives these instructions to the agent; it doesn't block calls based on discovery history.

Use the source's own reader tool for referenced resources. Toolway doesn't proxy native MCP `resources/read`. If a required resource is unavailable, the agent should report that before proceeding.

The discovery instructions tell agents to search shared context before acting and save memories and skills in Toolway. Pinned memory names and slugs get a separate 1,250-character budget. The [CLI brief](context-and-briefs.md) has more room.

## `execute`

`execute` runs the snippet in a QuickJS WebAssembly sandbox. Each connected tool is exposed as `tools.<source>.<tool>(args)` and resolves to `{ data, error }`. `return` the final value; `console.log` output comes back as logs.

```js
const issues = await tools.linear.list_issues({ assignee: "me" });
if (issues.error) return issues.error;
return issues.data.length;
```

| Limit | Value |
| --- | --- |
| Memory | 32 MB |
| CPU time | 5 s |
| Wall time | 120 s |
| Logs | 1,000,000 chars |

Arguments and return values must be JSON. A promise that never resolves fails as stalled rather than hanging the call.

## Gotchas

- Bearer requests are rate limited to 240 per minute per API key by default (`TOOLWAY_RATE_LIMIT_PER_MINUTE`). The counter is in memory, so a restart resets it.
- A source stuck in `needs_auth` still shows up in `list_connections`, but its tools fail until someone reconnects it in the dashboard. Agents can't fix that themselves.
