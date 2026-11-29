# metrics

Records how the harness is used (runs, tools, skills, subagents, cost, failures, interventions) in local JSONL files and summarises it with `/stats`. Nothing leaves the machine. No prompt, reply, file content or full command is stored: a `bash` call keeps its first word, plus the second for `git`, `npm`, `uv` and `gh`.

## Storage

`<agent dir>/metrics/<YYYY-MM-DD>.jsonl`, one record per line: `{ v: 1, t, session, project, type, ...fields }`. Types: `run`, `tool`, `usage`, `skill`, `subagent`, `compaction`, `ext`. Records are buffered and appended every 5 s and on `session_shutdown`. A failed write keeps the buffer (at most 10 000 records) and warns once per session. On `session_start`, day files older than `retentionDays` are deleted; other files are left alone.

## `/stats`

`/stats [today|week|month|session] [project|all]` — default `week`, current project. `/stats export` prints the metrics directory. Zero-read skills come from `SKILL.md` files under `<agent dir>/skills/`.

## Events from other extensions

Emit `metrics/event/v1` on `pi.events` with `{ ext, name, data? }` (`data` values: string, number or boolean; strings are cut to 100 characters). `/stats` reads these `ext`/`name` pairs: `guard`/`decision` (`decision`), `loop-guard`/`signal` and `stop`, `verify-gate`/`result` (`passed`, `round`), `edit-safety`/`block`, `redact`/`count` (`n`).

## Configuration

`<agent dir>/metrics.json` (global only):

```json
{ "enabled": true, "retentionDays": 90, "recordBashSubcommand": true }
```
