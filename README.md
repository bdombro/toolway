# Toolway

<p align="center">
  <img alt="MIT" src="https://img.shields.io/badge/license-MIT-f0a050?style=flat-square" />
  <img alt="MCP" src="https://img.shields.io/badge/protocol-MCP-7c5cff?style=flat-square" />
  <img alt="Bun" src="https://img.shields.io/badge/runtime-bun-fbf0df?style=flat-square&logo=bun&logoColor=black" />
  <img alt="SQLite" src="https://img.shields.io/badge/db-sqlite-0f80cc?style=flat-square&logo=sqlite&logoColor=white" />
</p>

<p align="center">
  Connect Linear, GitHub and Notion <b>once</b>. Bring the skills and memories you already have.<br />
  Claude Code, Codex, Cursor, Antigravity and Grokbot all see the same tools and the same context, from <b>your</b> server.
</p>

<p align="center">
  <a href="#-quick-start"><b>Quick start</b></a> ·
  <a href="#-connect-your-agents"><b>Connect agents</b></a>
</p>

<br />

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/dark-overview.webp" />
    <img src="docs/images/light-overview.webp" alt="Toolway dashboard: connected accounts, tool calls per agent and recent activity" width="960" />
  </picture>
</p>

## ✨ Why

Every agent lives on its own island. You log into Linear four times, copy the same skill to four folders, and teach Claude a rule that Codex never hears about.

Toolway gives your agents one MCP endpoint for tools, skills, and memory on your server. It doesn't run a model.

## 🎬 Features

How each one actually works, including the sharp edges: [docs/features](docs/features/README.md).

<table>
<tr>
<td width="45%">
<h3>Connect once, every agent gets it</h3>
<p>Search the catalog and install a connector with one click. Public ones are ready right away, the rest ask for an OAuth sign-in once. Every agent in the organization sees its tools.</p>
</td>
<td><img src="docs/images/features/catalog.webp" alt="The connector catalog with example providers and install options" width="100%" /></td>
</tr>
<tr>
<td width="45%">
<h3>Memory your agents share</h3>
<p>Notes linked with <code>[[slug]]</code>, versioned and checked for broken links or isolated notes. Switch to the graph to see how they connect.</p>
</td>
<td><img src="docs/images/features/memory.webp" alt="Example linked notes in shared memory" width="100%" /></td>
</tr>
<tr>
<td width="45%">
<h3>Skills that travel</h3>
<p>Your <code>SKILL.md</code> folders in one place. Turn a skill off without deleting it, open it to read or edit the instructions.</p>
</td>
<td><img src="docs/images/features/skills.webp" alt="An example skill open for inspection" width="100%" /></td>
</tr>
<tr>
<td width="45%">
<h3>One key per agent</h3>
<p>Create a key for each agent and get its config ready to paste for Claude Code, Codex, Grok and Cursor. Revoke one without touching the others.</p>
</td>
<td><img src="docs/images/features/keys.webp" alt="Example API keys named for individual agents" width="100%" /></td>
</tr>
<tr>
<td width="45%">
<h3>See what your agents use</h3>
<p>Calls, error rate and daily activity on the overview. The activity log shows every tool call, live, filtered by agent or connector.</p>
</td>
<td><img src="docs/images/features/usage.webp" alt="Example MCP calls and their results in the activity log" width="100%" /></td>
</tr>
<tr>
<td width="45%">
<h3>Hook up every agent in one command</h3>
<p>After installing with Just, <code>toolway setup</code> signs in through the browser and configures supported agents.</p>
</td>
<td><img src="docs/images/features/setup.webp" alt="The setup guide with the MCP endpoint and client options" width="100%" /></td>
</tr>
</table>

## 🚀 Quick start

The Just tasks install a macOS user service from this checkout. You'll need Bun, Just, and `~/.local/bin` on your `PATH`.

1. Run `bun install` from the repository root.
2. For a **new install only**, copy `.env.example` to `.env`. Set `TOOLWAY_SECRET` to a new random value (for example, generate one with `openssl rand -hex 32`).
3. Run `just install`, then open the dashboard with `just open` if it didn't open automatically. Complete first-time account setup.

Use `just update` after updating the source. Once installed, `toolway service stop|start|restart|status` controls and checks the service. `just uninstall` removes the service and command links without removing your configuration or database.

Toolway stores its database as `toolway.db` in `TOOLWAY_DATA`. Set `TOOLWAY_REQUIRE_EXISTING_DB=true` to prevent startup from creating a new database when the configured one is missing.

### Migrate in one command

On the computer where your agents live:

```sh
toolway migrate
```

`migrate` logs in through the browser if needed, then reads Claude Code, Codex, Cursor, Grok, Gemini and OpenCode: MCP servers, memories, skills and global instructions. It shows a summary per agent, asks once and sends everything.

Some accounts come connected, others ask for login, and local command servers stay on the agent.

## 🤖 Connect your agents

1. In the panel, open **Acesso → Configurar agentes**. The guide walks you through connecting accounts, creating a key and wiring each client.
2. Or paste the config yourself (replace the URL and key):

**Claude Code**

```sh
claude mcp add --scope user --transport http toolway http://localhost:4312/v1/mcp \
  --header "Authorization: Bearer tw_..."
```

**All of them at once** with the CLI: `toolway login`, then `toolway connect`.

OAuth connects directly to the provider. The callback uses `TOOLWAY_URL` and defaults to `/v1/oauth/callback`; set an optional `callbackPath` on a connection when the provider requires a different local path, such as `/callback`. See [OAuth for remote MCP](docs/oauth/README.md).

## 📥 Bring your context

The `toolway` CLI runs on the computer where your agents keep their files. After installing with Just, log in through the browser:

```sh
toolway login        # finds your server, opens the browser, saves this computer's key
toolway status       # server, organization and what is stored in it
toolway open         # opens the dashboard in the browser
toolway push         # memories, skills and global instructions from every installed agent
toolway pull         # brief into CLAUDE.md and AGENTS.md, new skills for connected agents
toolway sync         # push, then pull
toolway connect      # registers the MCP in Claude Code, Codex, Cursor and Grok
toolway sources add  # add a connection or import mcpServers configs
toolway logout       # revokes this computer's key and clears the config
```

Manage tools, connections, context, keys and organizations with `toolway <noun> <verb>`:

```sh
toolway tools search|list|get
toolway sources list|get|tools|add|edit|rm|test|login|account
toolway activity [summary]
toolway memories list|get|versions|add|edit|rm|import
toolway skills list|get|files|install|edit|rm
toolway catalog search|install
toolway context search|brief
toolway keys list|add|reveal|rm|activity
toolway orgs list|add|rename|rm|use
```

Run `toolway --help` for the full command list.

## 🗺️ Roadmap

- Tools page with per-tool approval policies
- Organization members and invites
- Activity log per API key

## Credits

Thanks to Anderson Medeiros and the upstream contributors. This project is based on their MIT-licensed v0.6.12 release. See [LICENSE](LICENSE).

See [CHANGELOG.md](CHANGELOG.md) for release history and [bdombro/toolway](https://github.com/bdombro/toolway) for the project repository.
