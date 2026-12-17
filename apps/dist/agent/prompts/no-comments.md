---
description: Delete comments that narrate code or excuse workarounds, and reshape the code that needed them.
argument-hint: '[files or diff scope]'
subagents: [comment-sicko]
inherit_context: false
---

# Remove unneeded comments

Scope: $@

Default to the uncommitted diff, including untracked files. For a diff scope,
give the agent the patch and say to judge only comments the diff adds or changes;
fall back to file paths with line ranges when the patch is too large. For named
files, give the paths. Include the applicable project rules.

Check each finding against the code before acting. Reject findings outside
the scope, deletions of comments a keep rule protects and flags that misread
intentional code. For a "do not remove" or "important" comment whose claim is
unclear, trace the named symbol or use `git-archaeology` first; if the claim
is false or still unproven, the comment goes.

Delete the accepted comments. For a `MUST KILL` flag, apply the change only
when it is private and keeps behavior, such as renaming a local or extracting
a function. Ask before removing a workaround, renaming an exported symbol or
changing a type others depend on, and report larger or out-of-scope reshapes
as open work. For a comment that guards a constraint, such as "keep in sync
with", offer the cheapest type, test or lint that enforces it and wait for
approval before replacing the comment.

Run the checks that cover the touched files. Report deleted comments per
file, code changes, rejected findings with reasons, offered encodings and
open work.
