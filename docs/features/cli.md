# CLI

`toolway` wires your local agents to the gateway and moves memories, skills and MCP servers between them and the server. Run it with no arguments in a terminal for an interactive menu, or `toolway <command> --help`.

## Commands

| Command | What it does |
| --- | --- |
| `setup` | First-run wizard: `login`, `connect`, `migrate`, `pull`, `doctor`. `--no-browser` prints the sign-in link |
| `login` | Browser approve flow; saves a per-computer key bound to your user. See [access.md](access.md) |
| `connect` | Registers the gateway MCP in every detected agent and turns off their native memory (below) |
| `migrate` | Imports agent MCP servers with their signed-in accounts, pushes memories and skills, then runs `connect`. `--yes` skips the confirmation; `--replace` also removes the migrated servers from the agents |
| `push` | Sends local memories, skills and global instructions to the server |
| `pull` | Writes the brief into agent instructions and skills into agent skill folders. `--agents a,b` limits targets; `--skills-dir <path>` writes skills to one folder |
| `sync` | `push`, then `pull`. Takes `pull`'s flags |
| `call <source.tool> [args]` | Calls a connector tool. Args as JSON (or `--yaml`) from the command line or stdin. Curl equivalent in [http-api.md](http-api.md) |
| `status` | Server, account and stored counts |
| `doctor` | Checks each agent uses only Toolway for memory and skills, and reports the server version |
| `open` | Opens the dashboard |
| `logout` | Revokes this computer's key and clears the config |
| `sponsor` | Opens the GitHub Sponsors page |
| `help` | Prints command help (`toolway <command> --help`) |

### Resource commands (`toolway <noun> <verb>`)

| Noun | Verbs and arguments | What it does |
| --- | --- | --- |
| `tools` | `search <query>`<br>`list [--schemas]`<br>`get <source>.<tool>` | Search tools, list all tools (with `--schemas` for full `inputSchema`), or inspect one tool's description and schema |
| `sources` | `list` \| `get <name>` \| `tools <name>`<br>`add [name] (--file <path>\|- \| --url <url>)`<br>`edit <name> [--file <path>\|-]`<br>`rm <name>` \| `test <name>`<br>`login <name>` \| `account <name> <new-name>` | Manage connectors. `add` accepts a source config or an `mcpServers` JSON snippet; `--url` detects auth first. `edit` without `--file`/`-` prints the current config |
| `activity` | `[--source <name>] [--limit <n>]`<br>`summary` | Show recent tool calls or a usage summary |
| `memories` | `list [--query <q>]` \| `get <slug>` \| `versions <slug>`<br>`add <slug> (--file <path>\|-)`<br>`edit <slug> (--file <path>\|-)`<br>`rm <slug>` \| `import <file>` | Read, create, update, delete, and import stored memories |
| `skills` | `list` \| `get <slug>` \| `files <slug>`<br>`install <source> [--skill <name or path>] [--list]`<br>`edit <slug> --file <path>` \| `rm <slug>` | Manage skills, or install one from GitHub, skills.sh or a local file. See [skills.md](skills.md) |
| `catalog` | `search [query]` \| `install <id>` | Browse and install connectors from the catalog |
| `context` | `search <query>` \| `brief` | Search stored context or print the agent brief |
| `keys` | `list` \| `add <name>` \| `reveal <id>` \| `rm <id>` \| `activity <id>` | Manage API keys |
| `orgs` | `list` \| `add <name>` \| `rename <id> <name>` \| `rm <id>` \| `use <name>` | Manage organizations (`use` runs `login` to acquire a key for that org) |

## Flags, JSON output, and exit codes

- Global flags: `--json`, `--no-motion`, `--verbose`, `-v` / `--version`, `-h` / `--help`.
- `--json`: prints only the result payload on stdout (no wrapper object). On error, prints `{"error":{"code":"...","message":"..."}}` on stdout and the message on stderr.
- `--yes`: skips confirmation prompts on `migrate` and destructive `rm` verbs (`sources rm`, `memories rm`, `skills rm`, `keys rm`, `orgs rm`) when running in a TTY. Non-interactive stdin also proceeds without prompting.
- Exit codes: `0` on success, `1` on API or runtime errors (including a declined confirmation), `2` on usage errors (unknown command, missing or unknown verb, or invalid flags/arguments).

## What connect changes on your machine

For each detected agent (Claude Code, Codex, Grok, Cursor, Gemini, Antigravity, OpenCode, Kimi Code, Hermes, OpenClaw, OpenMausbot), `connect`:

1. Adds a `toolway` MCP server entry with an `Authorization` header holding that agent's own key.
2. Pre-approves the gateway's tools where the agent supports it (Claude, Cursor, Codex).
3. Turns off the agent's native memory so it saves through the gateway instead:

| Agent | Setting |
| --- | --- |
| Claude Code | `autoMemoryEnabled: false` in `settings.json` |
| Codex | `features.memories`, `memories.generate_memories`, `memories.use_memories` set false in `config.toml` |
| Grok | `memory.enabled`, `memory_v2.enabled` false |
| Gemini | `experimental.autoMemory: false`, `save_memory` added to `tools.exclude` |
| Hermes | memory flags off in `config.yaml` |
| OpenClaw | `plugins.slots.memory: none` |

To get native memory back, revert that setting by hand. `connect` sets it again the next time it runs.

## Where things live

| What | Path |
| --- | --- |
| CLI config (key, organization name) | `~/.local/share/toolway/config.json` (or under `$TOOLWAY_DATA`) |
| Last push time | `state.json` in the same folder |
| Archived local memories | `archive/` in the same folder |

The CLI talks to `TOOLWAY_URL` from your shell, or `http://localhost:4312` when it's unset.

## Environment

| Variable | Effect |
| --- | --- |
| `TOOLWAY_URL` | Server address (default `http://localhost:4312`) |
| `TOOLWAY_DATA` | Shared data directory for the database, CLI config, push state, and archived memories (default `~/.local/share/toolway`) |
| `TOOLWAY_API_KEY` | Overrides the saved key (useful in CI) |
| `TOOLWAY_HOME` | Treat this as the home directory for every agent path |
| `TOOLWAY_MEMORY_DIR` | `push` reads memories only from this folder, skipping the default agent memory folders and global instructions |
| `TOOLWAY_SKILLS_DIR` | Same as `--skills-dir` |
| `KIMI_CODE_HOME` | Kimi Code config location |
| `TOOLWAY_SKIP_KEYCHAIN` | `migrate` won't read the macOS Keychain |
| `TOOLWAY_NO_MOTION`, `NO_COLOR`, `CI` | Turn off animations |

## Gotchas

- The key in `config.json` is plaintext (file mode 0600). Anyone who can read your home directory can use it.
- `connect` and `migrate` edit agent config files in place. Back them up if you hand-tune them.
- `migrate` reads agent credential files and, on macOS, the Keychain to copy OAuth tokens. Providers that rotate refresh tokens may sign the original agent out.
- `push` takes the first copy it finds when the same memory or skill exists in several agents.
