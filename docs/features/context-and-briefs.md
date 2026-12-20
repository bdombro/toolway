# Context and briefs

Context is how agents find the right [memory](memories.md) or [skill](skills.md) without loading all of them. It has two parts: a search tool the agent calls on demand, and a short brief written into each agent's global instructions so it knows what exists before it asks.

## search_context

Full-text search (SQLite FTS5, BM25 ranking) over memories and enabled skills.

| Param | Default | Notes |
| --- | --- | --- |
| `query` | required | Plain words |
| `kind` | both | `memory` or `skill` |
| `limit` | 8 | 1 to 30 |

Each hit returns slug, name, description and a short snippet. The agent then opens what it needs with `read_memory` or `read_skill`. Ranking is keyword-based, so a query has to share words with the target; synonyms won't match.

## The brief

`toolway pull` asks the server for a Markdown brief and writes it into each agent's global instructions file between `<!-- toolway:start -->` and `<!-- toolway:end -->`. Anything outside those markers is left alone; if the markers are missing the block is appended.

| Agent | File |
| --- | --- |
| Claude Code | `~/.claude/CLAUDE.md` |
| Codex | `~/.codex/AGENTS.md` |
| Grok | `~/.grok/AGENTS.md` |
| Gemini | `~/.gemini/GEMINI.md` |
| OpenCode | `~/.config/opencode/AGENTS.md` |
| Kimi Code | `~/.kimi-code/AGENTS.md` |
| Hermes | `~/.hermes/SOUL.md` |
| OpenClaw | `~/.openclaw/workspace/AGENTS.md` |

The brief contains, in order:

1. Golden rules: every pinned memory as name, slug and description. Bodies aren't included; the agent reads them on demand.
2. Memory index: unpinned memories grouped by type, one line each.
3. Skills index: enabled skills, one line each.
4. A short "how to use" footer telling the agent to search first and to save new facts with `write_memory`.

The whole brief is capped at 12,000 characters. After golden rules and the footer, 60% of what's left goes to memories and the rest to skills. Overflow ends in a "use search_context" line.

The [gateway discovery response](mcp-gateway.md#discovery-instructions) includes pinned memory names and slugs alongside Toolway's server instructions.

## Gotchas

- The brief's headings and footer are hard-coded in Portuguese ("Regras de ouro", "Índice de memórias", "Habilidades", "Como usar"), and so are the memory type groups.
- The brief is a snapshot. New memories don't appear in agent instructions until the next `pull` or `sync`. `search_context` is always live.
- Pinning is the only way to put a memory's existence in front of every agent unconditionally. Pin sparingly; every pin spends brief budget for everyone.
- There's no switch to turn context off. To stop it, don't run `pull`, remove the marked block, and leave the context tools uncalled.
