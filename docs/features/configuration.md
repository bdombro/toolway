# Configuration

Server settings come from environment variables. The launchd service from `just install` runs under zsh, so it picks up your `~/.zshenv` (including `PATH` for stdio connections), then loads `.env` at the repo root, which wins on conflicts. Boolean flags take `true`/`false`/`1`/`0`.

## Server environment

| Variable | Default | Effect |
| --- | --- | --- |
| `TOOLWAY_SECRET` | required | At least 32 chars. Encrypts connector config, OAuth tokens and the revealable copy of API keys, and signs dashboard sessions |
| `HOST`, `PORT` | `127.0.0.1`, `4312` | Listen address |
| `TOOLWAY_URL` | `http://localhost:<PORT>` | Public origin for agents, OAuth callbacks and links. Set it only behind a proxy or tunnel; otherwise it's built from `HOST` and `PORT`, with loopback and wildcard hosts shown as `localhost` |
| `TOOLWAY_DATA` | `~/.local/share/toolway` | Folder for `toolway.db` and CLI state (`config.json`, `state.json`, `archive/`) |
| `TOOLWAY_REQUIRE_EXISTING_DB` | `false` | Refuse to start instead of creating an empty database. Guards against a wrong data path |
| `TOOLWAY_ALLOW_SIGNUP` | `false` | Allow new accounts after the first. See [access.md](access.md) |
| `TOOLWAY_SETUP_TOKEN` | random per start | Fixed token (16+ chars) for the first-account setup link |
| `TOOLWAY_ALLOW_PRIVATE_URLS` | `true` | Allow connectors that resolve to localhost or LAN addresses |
| `TOOLWAY_RATE_LIMIT_PER_MINUTE` | `240` | Requests per API key per minute |
| `TOOLWAY_GOOGLE_CLIENT_ID` | unset | Your Google OAuth client ID for Google connectors |
| `TOOLWAY_GITHUB_CLIENT_ID` | unset | Your GitHub OAuth client ID for the GitHub catalog connector |
| `TOOLWAY_GITHUB_LOGIN_CLIENT_ID`, `TOOLWAY_GITHUB_LOGIN_CLIENT_SECRET` | unset | Enables "Sign in with GitHub" on the dashboard. Separate from the connector client above |
| `TOOLWAY_WEB_DIST` | `../web/dist` | Built dashboard assets |

OAuth callbacks use the same origin and listener as the gateway. See [../oauth/README.md](../oauth/README.md).

CLI environment variables are in [cli.md](cli.md).

## Running it on macOS

| Recipe | Does |
| --- | --- |
| `just install` | Builds the dashboard, links the CLI into `~/.local/bin`, installs and starts the `io.github.bdombro.toolway.server` launchd agent (starts at login, restarts on crash) |
| `just update` | Rebuild the dashboard and restart |
| `just restart`, `just start`, `just stop` | Service control. `stop` lasts until the next login or `start` |
| `just uninstall` | Removes the service and CLI links. Keeps the database and `.env` |
| `just open` | Opens the dashboard |

Server logs go to `~/Library/Logs/toolway-server.log`.

## Gotchas

- Back up `TOOLWAY_SECRET` with the database. With a different secret, connectors can't be read and keys can't be revealed; memories, skills and existing keys still work.
- With the default `HOST`, only this machine can reach the server. Changing it exposes the dashboard and gateway to your network.
