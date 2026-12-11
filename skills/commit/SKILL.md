---
name: commit
description: Create a local Git commit, draft a commit message, or stage only part of the changes. Use when the user asks to commit, asks for a commit message, or asks to stage specific files or hunks.
---

# commit

Follow the user's and the project's instructions on when a commit needs approval. Keep hooks enabled and leave
history as it is: no amend, rebase or force unless the user asks for that operation. Run the scripts with `bash` from
the repository root; `<skill>` below is this skill's directory.

When the `git_status`, `git_diff`, `git_stage` and `git_commit` tools are available, use them for steps 1, 2, 5 to 8 and
10: `git_status` for the state, `git_diff` for the staged diff, `git_stage` for paths or a hunk patch, and `git_commit`
for the commit. `git_commit` refuses with nothing staged or while a merge or rebase is in progress, runs the hooks, and
asks the user first unless the project set it not to. Steps 3, 4 and 9 still apply; the scanners run with `bash` on
`git diff --cached`. Without those tools, follow the bash steps below.

1. Run `bash <skill>/scripts/context.sh`. It prints the branch, any merge, rebase or cherry-pick in progress, the
   staged, unstaged and untracked files, the recent subjects with a summary of their style, and where the repository
   writes down its commit conventions. Use the staged changes by default. For a named scope, also inspect matching
   unstaged changes and untracked files. If an operation is in progress, ask whether this commit should conclude it.
2. If the scope holds no changes, report that and stop. If the selection is ambiguous, ask which changes to include
   before staging anything. For a stage-only request, run step 3, then go to step 7.
3. Read the selected diff and run both scanners. They scan the staged diff; pass `git diff` arguments such as
   `HEAD -- <paths>` for another selection. Both only know common patterns, so your own reading counts as much as
   theirs.
   - `bash <skill>/scripts/scan-secrets.sh` finds credentials. If you find a secret, stop before staging or committing
     and report the file and line, never the value.
   - `bash <skill>/scripts/scan-artifacts.sh` finds conflict markers, whitespace errors, debug statements, focused
     tests, binaries, large files and files usually kept out of version control. List each finding and ask whether to
     commit it as it is before going on.
4. Write the message in the repository's style: read the convention files `context.sh` named and follow the style
   summary and recent subjects. Without either, fill in [the message template](templates/message.txt). Write the
   message to a file from `mktemp` and run `bash <skill>/scripts/check-message.sh <file>`, adding `--conventional`
   when the repository uses Conventional Commits. Fix every error; a warning is a judgement call. Where the
   repository's written conventions differ from the script's defaults, the repository wins.
5. For a message-only request, return the draft and stop, with the index, working files and history untouched.
6. If the staging area matches the request, commit it as prepared with `git commit -F <file>`, without path
   arguments, so unstaged edits stay out.
7. Otherwise stage only the requested changes, keeping everything else where it is:
   - When the staging area already holds changes outside the request and the user asked to commit, ask whether they
     belong in this commit before staging anything. Never unstage them yourself.
   - Whole files: `git add -- <paths>`. Part of a file: save the requested hunks from `git diff -- <file>` as a patch
     (split a hunk that mixes requested and unrelated lines), run `git apply --cached --check <patch>`, then
     `git apply --cached <patch>`. `git add -p` needs a terminal; do not use it. Do not reset, stash or check out
     files to get there.
   - Check `git diff --cached` holds the earlier staged changes plus exactly the requested ones, `git diff` still
     holds the unrelated edits, and `HEAD` did not move.
   - For a stage-only request, report what is staged and what remains unstaged, and stop without committing.
8. Commit with `git commit -F <file>`, without path arguments or `--all`.
9. If a hook fails, read its output and the diff, fix the cause, and commit again.
10. Report the short hash and subject from `git log -1 --oneline` and any remaining changes from `git status --short`.
