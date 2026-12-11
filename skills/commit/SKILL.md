---
name: commit
description: Create a local Git commit or draft a commit message for selected changes.
---

# commit

## Commit workflow

1. Read `git status --short` and `git diff --cached`. Use the staged changes by default. For a named scope, also inspect matching unstaged changes and untracked files.
2. If the scope contains no changes, report that and stop. If the selection is ambiguous, ask which changes to include before staging anything.
3. Inspect the selected diff for leaked secrets, credentials, or unintended debug artifacts. If you find any, stop and report them before staging or committing.
4. Describe the selected change in the repository’s commit-message style. Look for written conventions and recent commits. If neither gives a style, use a short imperative subject.
5. For a message-only request, return the draft now. Leave the staging area, working files, and commit history intact.
6. If the staging area matches the request, use it as prepared. Omit path arguments to `git commit` to keep unstaged edits out of the commit.
7. Otherwise, prepare only the requested changes. Preserve unrelated staged and unstaged edits, including edits in the same file. Review the exact diff to be committed.
8. Create the local commit with the reviewed message. If a hook fails, inspect the failure and the current diff before retrying. Keep hooks enabled.
9. After success, read the short hash and subject from `git log -1 --oneline`. Report them with any remaining changes from `git status --short`.
