---
description: Compare two Git patch series across a rebase or rewrite
argument-hint: '<old-range> <new-range>'
---

Compare the old range $1 with the new range $2. Full request: $ARGUMENTS

Resolve both ranges and confirm what they cover. Match the patches with `git range-diff`, then read the unmatched and
materially changed pairs hunk by hunk. Account for reordered, split and squashed commits instead of matching by commit
ID or subject alone; for merge commits or ambiguous matches, read the diffs directly. Leave Git state unchanged.

List the behaviour that was dropped, added or changed, with commit and hunk or `path:line` references. Keep
message-only and context-only edits apart from changes in behaviour, and say which ranges you compared and what the
comparison could not match.
