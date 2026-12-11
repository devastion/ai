---
description: Walk a reviewer through a diff in reading order
argument-hint: '[ref | range]'
---

Walk me through ${1:-the uncommitted changes, or the current branch since it left the default branch when there are none} as a guide for a human reviewer. Read the whole diff and enough surrounding code to explain it. Change no files and do not judge the change; explain it.

1. Start with two or three sentences: what the change does and why, as far as the diff and commit messages show.
2. Order the files the way a reviewer should read them: the core change first (new types, interfaces, schema), then
   the code that uses it, then tests, config and docs. Group mechanical changes (renames, moves, formatting) into one
   line.
3. For each file or group: what changed and how it connects to the previous step, citing `file:line`.
4. End with where to look hardest: behaviour that changes for existing callers, risky or subtle lines, and what the
   tests in the diff do not cover.
