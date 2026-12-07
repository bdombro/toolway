# HTTP API

The same connector tools the [MCP gateway](mcp-gateway.md) exposes can be called as plain REST under `<TOOLWAY_URL>/v1`. It's what `toolway call` and `toolway tools` use. Reach for it from scripts, CI or other machines where the CLI isn't installed; agents should stay on MCP.

This page covers the tool-calling surface only. The dashboard's other `/v1` routes (orgs, keys, OAuth, onboarding) follow the UI and aren't meant for scripting.

## Auth

Send an API key as `Authorization: Bearer tw_...`. Keys are scoped to one organization, so every route below only sees that org's connections. See [access.md](access.md) for creating keys.

Bearer requests share the gateway's rate limit: 240 per minute per key by default (`TOOLWAY_RATE_LIMIT_PER_MINUTE`).

## Responses

Every route returns `{ "data": ..., "error": null }` on success. On failure it returns `{ "data": null, "error": { "code", "status", "message" } }` with the same HTTP status, e.g. `TOOL_NOT_FOUND` (404) or `RATE_LIMITED` (429).

## Routes

| Route | What it does |
| --- | --- |
| `GET /v1/tools?query=&source=&limit=&schemas=` | Searches tools across connections. Without `query` or `limit` it returns every tool; with a query, 25 by default. `schemas=true` adds each tool's `inputSchema` and any upstream `outputSchema`, so `GET /v1/tools?schemas=true` loads the whole catalog in one call |
| `GET /v1/tools/<source>.<tool>` | One tool's `name`, `description`, `inputSchema` and any upstream `outputSchema`. The cheapest way to get a single pair of schemas before calling it |
| `GET /v1/sources/<source>/tools` | Every tool on one connection |
| `POST /v1/sources/<source>/tools/<tool>/call` | Calls a tool. Body `{ "args": { ... } }`; omit `args` for zero-argument tools |

Tool names are the same `source.tool` names the gateway uses. Calls are logged in [activity](activity.md) against the key, same as MCP calls. A paused connection fails with `CONNECTION_FAILED`.

`outputSchema` is optional. MCP servers can declare it for structured results, but many tools don't. OpenAPI and Google tools currently report only `inputSchema`. When `outputSchema` is absent, Toolway doesn't infer a result shape from a sample or call.

## Example

Find a Slack user, then read your DM history with them:

```sh
curl -s "$TOOLWAY_URL/v1/sources/slack/tools/slack_search_users/call" \
  -H "Authorization: Bearer $TOOLWAY_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"args":{"keywords":"basman"}}' | jq .

curl -s "$TOOLWAY_URL/v1/sources/slack/tools/slack_read_channel/call" \
  -H "Authorization: Bearer $TOOLWAY_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"args":{"channel_id":"U2G1FNZNW","limit":100}}' | jq '.data'
```

The CLI equivalent is `toolway call slack.slack_read_channel '{"channel_id":"U2G1FNZNW","limit":100}'`.
