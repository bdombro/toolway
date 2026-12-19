# Activity

The gateway logs one row per tool call so you can see which agent called what, whether it worked, and how long it took. View it at `/activity`; `/overview` summarizes it.

## What's recorded

| Recorded | Not recorded |
| --- | --- |
| Organization, API key, source, tool, success, duration, time | Arguments, results, error messages |

What counts as a call:

- Every connector tool call, whether through `call_tool`, each call made inside an `execute` script, or `toolway call`.
- Gateway tools: `list_connections`, `search_tools`, `get_server_instructions` and `search_context` under the source `toolway`; memory reads and writes under `memories`; skill reads and writes under `skills`. For memories and skills the slug is stored as the tool name, so you can see which ones agents actually open.
- `execute` itself isn't a row, only the connector calls inside it.

The dashboard groups `toolway`, `memories` and `skills` as "Context".

## Dashboard

`/activity` filters by key, source, status and free text. Each key's page at `/api-keys` shows that key's calls.

`/overview` shows call count, errors, error rate and change against the previous period, average duration, a daily chart, the busiest connectors and tools, and recently used skills and memories.

## Gotchas

- The feed isn't streamed. The dashboard refetches every 15 seconds.
- Rows are never pruned. The table grows with every call until you delete the database.
- Since arguments aren't stored, activity can tell you a call failed but not why. Check the agent's transcript.
