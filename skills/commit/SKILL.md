---
name: commit
description: Create a local Git commit or draft a commit message for selected changes. Use when the user asks to commit or asks for a commit message.
---

# commit

Follow the user's and the project's instructions on when a commit needs approval. Keep hooks enabled and leave
history as it is: no amend, rebase or force unless the user asks for that operation.

1. Read `git status --short` and `git diff --cached`. Use the staged changes by default. For a named scope, also
   inspect matching unstaged changes and untracked files.
2. If the scope holds no changes, report that and stop. If the selection is ambiguous, ask which changes to include
   before staging anything.
3. Inspect the selected diff for secrets, credentials and stray debug artifacts. From the repository root, run
   `bash <this skill's directory>/scripts/scan-secrets.sh` (it scans the staged diff; pass `git diff` arguments such
   as `HEAD -- <paths>` for another selection) and read the diff yourself as well: the script only knows common
   patterns. If you find a secret, stop before staging or committing and report the file and line, never the value.
4. Write the message in the repository's style: read its written conventions and `git log --oneline -n 20`. Without
   either, use a short imperative subject.
5. For a message-only request, return the draft and stop, with the index, working files and history untouched.
6. If the staging area matches the request, commit it as prepared. Run `git commit` without path arguments so
   unstaged edits stay out.
7. Otherwise stage only the requested changes, preserving unrelated staged and unstaged edits (use `git add -p` for
   part of a file). Review `git diff --cached` before committing.
8. If a hook fails, read its output and the diff, fix the cause, and commit again.
9. Report the short hash and subject from `git log -1 --oneline` and any remaining changes from `git status --short`.
