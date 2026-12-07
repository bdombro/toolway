# MCP gateway

Agents connect to one MCP endpoint, `<TOOLWAY_URL>/v1/mcp`, with `Authorization: Bearer tw_...`. They don't see each upstream connector as its own MCP server. They get a small fixed set of meta-tools for finding and calling connector tools, plus tools for memories and skills. Scripts can call the same tools without MCP; see [http-api.md](http-api.md).

## Tools

| Tool | Inputs | What it does |
| --- | --- | --- |
| `list_connections` | none | Every connected source with status, tool count and its reconnect link. Config is redacted |
| `search_tools` | `query?`, `source?`, `limit?` | Searches tools across connected sources. Default limit 25. Returns full input schemas and any declared output schemas when 10 or fewer match; an empty query lists everything |
| `call_tool` | `name`, `args?` | Calls one tool by full name, `source.tool` |
| `execute` | `code` | Runs async JavaScript that chains tools. Only registered when `TOOLWAY_ENABLE_EXECUTE` is on (default on) |
| `search_context` | `query`, `kind?`, `limit?` | Full-text search over memories and enabled skills. See [context-and-briefs.md](context-and-briefs.md) |
| `read_memory`, `write_memory`, `import_memory` | | See [memories.md](memories.md) |
| `read_skill`, `read_skill_file`, `write_skill`, `write_skill_file` | | See [skills.md](skills.md) |

Every tool except `execute` is always registered. There's no switch to hide the memory or skill tools.

## Tool names

Connector tools are named `source.tool`, where `source` is the connection's name. Source names are normalized to lowercase `a-z0-9_` ("My Linear" becomes `my_linear`), and `summary`, `import` and `reconnect` are reserved. Calling a tool on a disabled source fails as paused.

## Handshake instructions

At connect time the gateway sends instructions that tell the agent to use `search_tools` and `call_tool`/`execute`, to send the user to the dashboard when a source shows `needs_auth`, and to treat Toolway as its memory: search context before acting, save facts with `write_memory`, write skills with `write_skill`, and never keep memory in native or local files. Pinned memories are appended as golden rules.

The whole thing is cut at 2,000 characters. Long golden rules get truncated in the handshake; the CLI brief has more room. See [context-and-briefs.md](context-and-briefs.md).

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

Turn it off with `TOOLWAY_ENABLE_EXECUTE=false`. Agents then only get `call_tool`, one call per round trip.

## Gotchas

- Bearer requests are rate limited to 240 per minute per API key by default (`TOOLWAY_RATE_LIMIT_PER_MINUTE`). The counter is in memory, so a restart resets it.
- A source stuck in `needs_auth` still shows up in `list_connections`, but its tools fail until someone reconnects it in the dashboard. Agents can't fix that themselves.
