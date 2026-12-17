---
name: show-me-your-work
description: Keep an append-only decision log with evidence pointers during long-running, unattended or multi-phase work, then audit it before handing back. Use when someone must trust work they did not watch, not for short interactive edits.
---

# Leave a trail a reviewer can check

Keep one TSV log with the columns `ts`, `phase`, `decision`, `why`,
`evidence` and `result`. Default to `decisions.tsv` in the working directory,
or `.audit/<task>.tsv` when several efforts run at once. Leave it untracked
unless the user asks to commit it.

Append rows from the working directory with this skill's helper, never
placing the log inside the skill directory:

```sh
bash <skill directory>/scripts/log.sh <log path> <phase> <decision> <why> <evidence> <result>
```

The helper adds the header and a UTC timestamp, flattens tabs and newlines,
and prefixes cells that a spreadsheet would read as formulas.
Write cells in plain words, as you would tell a teammate. Evidence is a
pointer, not prose: a commit, `path:line`, an output file, a test name or a
screenshot path. Result is a short state such as `tests pass`, `reverted`,
`inconclusive` or `open`.

Log decision points, not every action: a fork chosen and why, a unit
finished with its check, a pivot or revert with its trigger, a blocker, a
gate fixed. In a loop, log one row per iteration. Never edit or delete a row.
Add a row that supersedes a wrong one.

When a session continues an existing log, read its last rows first. Then add
a row with phase `start` that names the session (`$PI_SESSION_ID` if set)
and the time range of earlier rows it did not write. Use `start` for nothing
else.

## Before handing back

1. Audit this session's rows against what happened. Use the conversation; if
   it was compacted and `$PI_SESSION_FILE` is set, search that file instead of
   reading it whole. Each row must match a real decision, and each evidence
   pointer must resolve and show what the row claims. Add rows for forks and
   abandoned approaches that shaped the work, and superseding rows for wrong
   ones.
2. With permission to delegate, give `verifier` the original requirements as
   acceptance criteria, the log path and the evidence paths, and ask which
   criteria the logged evidence does not establish. For decisions that look
   risky in hindsight, ask `critic` separately. Your own reread is not
   independent review.
3. End the reply with an `Attention` section. Name who reviewed the trail, or
   say no independent review ran. Then list each flag with its row, or write
   "No flags".

Render the log for reading with `column -s $'\t' -t <file>`.
