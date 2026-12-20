# Connectors

A connector (called a source in the API) is one upstream account whose tools the gateway exposes as `source.tool`. Connect it once in the dashboard and every agent with a key for that organization can call it.

## Kinds

| Kind | Config | Auth |
| --- | --- | --- |
| Remote MCP (`mcp`) | `url`, optional `headers` | Bearer header, or OAuth sign-in through the dashboard |
| OpenAPI (`openapi`) | `spec` (URL or document), optional `baseUrl`, `headers`, `query` | Static headers or query params |
| Google (`google`) | `services`: any of `calendar`, `docs`, `sheets`, `slides`, `drive`, `gmail`, `forms`, `meet` | Google OAuth |
| Local command (`stdio`) | `command`, `args`, `env` | Whatever the command does |

Local command sources run on the server, not on the agent's machine. Any authenticated caller can manage them within its own organization.

For Streamable HTTP and stdio sources, Toolway uses the MCP SDK to negotiate `2026-07-28` via `server/discover` or `2025-11-25` via `initialize`. For stdio, the SDK starts a short-lived probe process before starting the connection process. The source's tool view shows the negotiated revision and the server's advertised instructions when available.

## Adding one

1. Catalog: `/connectors?tab=catalog` lists built-in entries (Linear, GitHub, Notion, Atlassian, Stripe, Vercel, Sentry, Google services and more). The list is compiled into the server, not fetched. Public entries work right away; the rest ask for OAuth or a token.
2. Custom: add a remote MCP URL, OpenAPI spec, or local command yourself.
3. From your agents: `toolway sources add --file <path>` imports `mcpServers` configs (such as from Claude Code, Codex, Grok, Cursor, Gemini and OpenCode) and creates matching connectors, or `toolway sources add <name> --url <url>` adds one by URL. `toolway migrate` reads local agent configs and also carries over their signed-in accounts. See [cli.md](cli.md).

The same provider can be connected more than once (for example a work and a personal GitHub) by adding another account under a different name.

## Sign-in and reconnect

The gateway connects directly to the provider for OAuth. Use your own Google, GitHub, or custom provider client where needed. Callback setup and redirect URI problems are covered in [../oauth/README.md](../oauth/README.md).

Access tokens refresh on their own. Remote MCP uses the MCP SDK's refresh and keeps the old refresh token when the provider doesn't send a new one. Google refreshes a minute before expiry. If Google rejects the refresh token, the source drops to `needs_auth`.

A source shows one of `idle`, `ok`, `error` or `needs_auth`. Sources in `needs_auth` are collected on `/connectors/reconnect`. Agents get told to send you there; they can't sign in on your behalf.

## Pausing

Disabling a source disconnects it and drops its tools from `search_tools`. Calls to it fail as paused. There's no per-tool toggle; it's the whole source or nothing.

## Gotchas

- Source config (including headers and tokens) and OAuth state are encrypted with `TOOLWAY_SECRET`. Change the secret and every stored connector becomes unreadable. See [configuration.md](configuration.md).
- URLs that resolve to private addresses (`localhost`, LAN) are allowed by default; block them with `TOOLWAY_ALLOW_PRIVATE_URLS=false`.
- A connector that works directly in Claude Code doesn't mean the gateway is signed in. The gateway holds its own tokens.
- `migrate` can copy refresh tokens from agent credential files. Some providers rotate refresh tokens on use, so the agent that held it may have to log in again.
