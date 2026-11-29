# scoped-rules

Loads rules that apply only to some paths (SQL migrations, generated code, a legacy module) when the agent touches those paths, instead of keeping them in `AGENTS.md` for every turn. Rules are instructions; `guard` enforces.

## Rule files

- Global: `<agent dir>/rules/*.md`. Project: `<cwd>/<CONFIG_DIR_NAME>/rules/*.md`, read only for a trusted project. A project rule replaces a global rule with the same file name.
- `description` and `globs` (a list of strings, or one string) are required. Globs are matched with `path.matchesGlob` against the path relative to `cwd`. A directory path (`ls migrations`) also matches `migrations/**`.
- A body over 4 KB is truncated with one warning. An invalid file is skipped with one warning.

```markdown
---
description: Rules for SQL migrations
globs: ["migrations/**", "**/*.sql"]
---
- Every migration is reversible: write `down` as well as `up`.
```

## Behaviour

| Event | Result |
| --- | --- |
| `read`, `grep`, `find`, `ls` on a matching `path`, rule not yet shown | The result gets `<rules file="…" applies-to="<glob>">…</rules>` appended |
| `edit`, `write` on a matching `path`, rule not yet shown | Blocked once with `Project rules apply to <path>. Follow them, then retry:` and the block. The retry is allowed |

Several matching rules are shown together in file-name order, at most 8 KB in total; the last one that does not fit is cut, and one with no room is shown on the next match. Paths are normalised like pi (`@`, `file://`, `~`). Paths inside `bash` commands are not matched.

pi checks all tool calls of one assistant message before the model sees any result. So after a block, every other matching `edit`/`write` of the same turn is blocked too, each with the rule; retries in the next turn are allowed. Nested calls (`parentToolCallId` set) never reach the transcript: nested edits are blocked without marking the rule shown, and nested results get nothing appended.

## Shown state

A rule is shown when a whole `<rules file="…">…</rules>` block, as this extension writes it, is in the result of read, grep, find, ls, edit or write (a block reason included; other tools such as bash are ignored), or in a `scoped-rules:shown` entry (written whenever a rule is shown), on the current branch after the latest compaction. The set is rebuilt on `session_start`, `session_tree` and `session_compact`, so a rule shows again after a compaction or after `/tree` to an earlier point.

## Commands

- `/rules` lists rules with source, globs, description, shown state and skipped files.
- `/rules check <path>` lists the rules that match a path.
- `/rules reload` reloads rule files.
