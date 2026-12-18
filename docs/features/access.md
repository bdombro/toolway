# Accounts, organizations and keys

Everything stored (connectors, memories, skills, activity) belongs to an organization. People sign into the dashboard with an account; agents and the CLI authenticate with an organization API key.

## First account and signups

On first start the server prints a setup link (`/login?mode=signup&token=...`). Only that link can create the first account, which becomes the owner. Set `TOOLWAY_SETUP_TOKEN` to choose the token instead of getting a random one per start.

After that, signups are closed unless `TOOLWAY_ALLOW_SIGNUP=true`. The dashboard has no invite flow.

Sign-in is email and password. GitHub sign-in shows up when `TOOLWAY_GITHUB_LOGIN_CLIENT_ID` and `TOOLWAY_GITHUB_LOGIN_CLIENT_SECRET` are set.

## Organizations

Each account gets a personal organization on first sign-in. From `/settings/organization` you can create more, switch the active one, rename, and delete (owner only). Roles are owner, admin and member. Roles currently govern organization administration.

## API keys

Keys start with `tw_` and belong to one organization. Three ways to get one:

| How | Name | Notes |
| --- | --- | --- |
| Dashboard, `/api-keys` | You choose | Shows per-key activity |
| `toolway login` | One per computer | Browser approve flow: the CLI shows a code, you approve it in the dashboard, the CLI polls for the key |
| `toolway connect` | `<agent> · <hostname>` | Issued with the computer's key. Reuses the agent's current key if it still works; otherwise issues a new one and revokes older keys with the same name |

Keys are stored encrypted with `TOOLWAY_SECRET`, so the dashboard can reveal a key again later. Keys created before that storage existed can't be revealed.

`/setup` shows copy-paste config for Claude Code, Codex, Grok, Cursor, Gemini, Antigravity and OpenCode if you'd rather not run `connect`.

## Settings

| Page | What's there |
| --- | --- |
| `/settings/profile` | Name |
| `/settings/preferences` | Theme and language |
| `/settings/organization` | Organizations above |
| `/settings/server` | Server URL and MCP endpoint |
| `/settings/about` | Version |

## Gotchas

- Deleting a key immediately breaks every agent using it. Check `/api-keys` for `<agent> · <hostname>` names before deleting.
- `toolway logout` revokes this computer's key, not the agent keys `connect` handed out.
- The CLI keeps its key in plaintext in `~/.local/share/toolway/config.json` (mode 0600). See [cli.md](cli.md).
