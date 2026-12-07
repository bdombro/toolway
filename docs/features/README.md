# Features

What Toolway does, one page per feature. Start with the gateway: everything else either feeds it or watches it.

## Using it

| Doc | Answers |
| --- | --- |
| [mcp-gateway.md](mcp-gateway.md) | What agents see at `/v1/mcp`: the tools, the handshake instructions, `execute` |
| [connectors.md](connectors.md) | How upstream accounts (remote MCP, OpenAPI, Google, local commands) get connected and called |
| [memories.md](memories.md) | What a memory is, linking, versions, health checks |
| [skills.md](skills.md) | Where skills come from and how they reach agents, over MCP and on disk |
| [context-and-briefs.md](context-and-briefs.md) | Why agents call `search_context`, what golden rules are, what `pull` writes into `CLAUDE.md` and friends |
| [access.md](access.md) | Accounts, organizations, API keys |
| [activity.md](activity.md) | What gets logged per tool call and what the overview shows |
| [cli.md](cli.md) | Every `toolway` command and which agent files it touches |
| [http-api.md](http-api.md) | Calling connector tools over plain REST with curl or scripts |

## Running it

| Doc | Answers |
| --- | --- |
| [configuration.md](configuration.md) | Server env vars, database location, `just` recipes |
| [../oauth/README.md](../oauth/README.md) | Upstream OAuth sign-in and redirect URI failures |
