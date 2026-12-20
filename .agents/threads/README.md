<!-- Generated from the agent-ctx template: templates/threads-README.md -->
# Agent threads

## Who

This directory is shared by agent conversations working in its containing agent root.
The agent that starts or resumes a thread owns its artifact selection and acceptance.
Delegated agents may write only the files assigned to them.

## What

This is the durable home for thread transcript captures, summaries, and shared-plan
links. Each child directory is one conversation thread named by its canonical
`<transcript-id>` (multiple transcripts under one thread are not allowed). Source code
and general project documentation stay in their normal repository locations.

## Why

Resolve one deterministic thread directory per session ID instead of making every skill
invent directory naming and lookup rules. Agents should be able to resume work without
replaying the whole conversation or choosing among duplicate thread directories.

## When

- Read this file before creating, locating, or indexing a thread
- Resolve a thread through `agent-ctx` before writing child artifacts
- All workspace-local resolution uses the invocation directory's `.agents`; do not
  walk upward to the Git root or replace a nested location
- Reuse the matching `<transcript-id>/` (or legacy) directory before creating a new one
- Preserve legacy directories unless migrating them with `/agent-ctx catchup`
- Update the index when a thread is created, pruned, or materially changes overview

## How

1. Use `/agent-ctx init` to create the directory for the active or named
   conversation without capturing a transcript. Use `/agent-ctx current` for
   read-only resolution. Use `/agent-ctx catchup` to update an existing layout
   without recapturing the thread.
2. Use `agent_ctx.thread.existing_path`; otherwise use
   `agent_ctx.thread.suggested_path` (`{agentsDir}/threads/<transcript-id>`).
3. Keep persistent capture artifacts (`README.md`, `transcript-summary.yaml`, and
   explicitly requested raw `transcript-*.yaml` or `refs/`) directly inside
   `<transcript-id>/`.
4. Never store secrets, credentials, private reasoning, confidential source, or unsafe
   full transcripts here.
5. Do not invent parallel summaries or state files when an owning artifact already
   exists.

## Copying or moving a thread

Ask `agent-ctx` to coordinate the transfer. It owns destination validation, root
index and `.gitignore` updates, capture selection, reference policy, and the final
`Additional instructions` prompt. Choose whether to prune selected transcript
captures on the source side, the destination side, or neither. Follow the owning
skills for legacy thread-local artifacts. Shared epic plans stay in place unless
explicitly selected separately.
Verify a move destination before removing selected source artifacts.

## Skills

- `agent-ctx`: resolves `$PWD/.agents` and thread identity, owns this
  directory's templates, and handles transcript find/capture/prune/summary plus
  `/agent-ctx continue`
- Shared epic plans live under `.agents/epics/`. Link to them from the thread's
  `README.md`; don't copy their design, architecture, implementation, or status
  into the thread.
- `epic`: owns the complete shared-plan lifecycle, including plan routing,
  `design/`, `architecture/`, rendered briefs, live run state, waves, and verification
- `plan-suggestions`: stores `suggestions.md` in the shared plan
- `swarm-mode`: stores its state, map, tasks, decisions, and local bus in the shared plan
- Other skills may write here only when they document an owned path and reuse the
  resolved thread

## Structure

Every path is conventional and optional unless the owning skill says otherwise.

```text
threads/
├── README.md
├── .gitignore
└── <transcript-id>/
    ├── README.md (title, created_at, summary, and links to shared epic plans)
    ├── transcript-summary.yaml
    ├── continuations.json (local continuation source metadata; gitignored)
    ├── transcript-nothink.yaml (explicit raw only)
    ├── transcript-full.yaml (explicit raw only)
    └── refs/ (explicit raw only)
        └── <round-ts>/
            └── <tool-artifact>.md
```

### Root files

- `README.md`: operating guide and index for all threads in the workspace
- `.gitignore`: ignores raw verbatim captures (`*/transcript-full.yaml`,
  `*/transcript-nothink.yaml`), `*/refs/`, and `*/continuations.json` while keeping
  `README.md` and `transcript-summary.yaml`

### Thread files and directories

- `<transcript-id>/README.md`: capture creation date, short conversation summary
  (even without a turn-by-turn YAML summary), and links to shared plans in
  `.agents/epics/`; several threads may link to the same plan
- `<transcript-id>/transcript-nothink.yaml`: verbatim transcript without thinking;
  persisted only for explicit raw capture
- `<transcript-id>/transcript-full.yaml`: verbatim transcript including thinking;
  persisted only for explicit raw capture
- `<transcript-id>/transcript-summary.yaml`: turn-by-turn summary suitable for
  continuation and tracking. It describes tool actions and outcomes in prose and
  never links to `refs/`.
- `<transcript-id>/continuations.json`: local detection metadata for `/agent-ctx
  continue` sources, omitted setup rounds, and whether source summaries should be
  prepended. It is ignored by Git.
- `<transcript-id>/refs/<round-ts>/`: bounded tool payloads linked from explicit
  raw transcript entries

Continuation setup is capture metadata, not conversation content. The command,
thread selection, and transcript-loading rounds are omitted from temporary summary
input and explicit raw captures. `/agent-ctx capture`
asks whether to prepend loaded source summaries into `transcript-summary.yaml`;
defaulting to no keeps the summary native to this session.

Legacy `<YYYYMMDD_HHMM__title>/` or `<YYYY.MM.DD HH.MM - title>/` directories
(including `state.md`, `workspace.md`, `bus.db`, `plans/`, or `transcripts/`) remain
readable until migrated with `/agent-ctx catchup`.

Use `/agent-ctx prune` with free-text instructions for a saved
`transcript-summary.yaml` in place. During capture, honor prune instructions if
the human included them. Raw full/nothink captures and refs are never pruned.

## Index

Use the thread's creation time in UTC. Keep it when updating or transferring an
entry. Order oldest first, break ties by path, and put `unknown` dates last. Note
any `pruned` variants in the entry when a capture has been pruned.

| Thread | Meta | Overview |
| --- | --- | --- |
| [toolway-ups](bd42e30d-650f-4256-8569-c621a6bf4b58/)<br>`bd42e30d-650f-4256-8569-c621a6bf4b58`<br>last: `2026-12-07 12:35:56 GMT` | `2026-12-07 12:35:56 GMT`<br>20 rounds · ~3k tok | Improved and documented Toolway's HTTP API and MCP tool behavior, including a working Slack direct-message example, uncapped tool discovery with optional schemas, MCP `outputSchema` pass-through, and dashboard rendering. API and CLI checks… |
| [Eradicate Runelay traces](510beee3-ef46-40a7-b98a-c39995d85238/)<br>`510beee3-ef46-40a7-b98a-c39995d85238`<br>last: `2026-12-08 12:21:06 GMT` | `2026-12-08 12:21:11 GMT`<br>2 rounds · ~1k tok | Goal: capture this thread transcript. Outcome: validated worker summaries and an assembled transcript summary are complete. Open items: none. |
| [toolway-mcp-2026-07-28](01a29398-d0ee-7c13-8bb6-61be74a6a13d/)<br>`01a29398-d0ee-7c13-8bb6-61be74a6a13d`<br>last: `2026-12-20 13:16:35 GMT` | `2026-12-20 13:16:38 GMT`<br>15 rounds · ~2k tok | Upgrade Toolway MCP support to 2026-07-28 while preserving 2025-11-25 compatibility. Migration work began, and OAuth discovery metadata was approved for the existing encrypted attempt record. Open items: finish implementation, test both pr… |
