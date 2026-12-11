---
name: merge
description: Merge, rebase, cherry-pick or apply a stash and resolve the resulting conflicts. Use when the user asks to integrate branches or commits, or when Git has stopped on conflicts.
---

# merge

Confirm with the user before `--abort`, `reset --hard`, `checkout -- <file>`, a force push, or anything else that
discards work. Keep hooks enabled.

When the `git_status`, `git_diff`, `git_merge`, `git_rebase` and `git_stage` tools are available, use them for steps 1
and 2 (`git_status` names the operation; a failed `git_merge from_base` or `git_rebase onto_base` returns the conflict
report), step 5 (`git_stage` each resolved file), and step 7 (`git_merge continue` or `git_rebase continue`; `abort`
and `skip` ask the user). Landing a Task worktree is `git_merge land`, and `git_worktree finish` runs the whole
lifecycle, stopping where the agent must act. Without those tools, follow the bash steps below.

1. Find the state. Run `git status`. If an operation is already in progress, pick it up. Otherwise start the one the
   user asked for (`git merge`, `git rebase`, `git cherry-pick`, `git stash pop`) on a clean working tree; with
   uncommitted changes, ask how to handle them first.
2. From the repository root, run `bash <this skill's directory>/scripts/conflicts.sh`. It names the operation, the
   two sides, and for each conflicted file the commits on each side since their merge base.
3. For each conflict, learn what each side meant before editing: read the base and both sides of the file
   (`git show :1:<file>`, `:2:<file>`, `:3:<file>`) and those commits (`git show <commit> -- <file>`).
   Combine both intentions in the result instead of picking a side. When the intentions contradict, show both and ask
   the user.
4. For lockfiles and generated files, take either side, resolve their sources first, then regenerate with the
   project's command (its install or generator). Never edit conflict markers in a lockfile by hand.
5. Stage the resolved files and run `git diff --cached --check`, which reports leftover conflict markers.
6. Run the project's checks, including one that exercises each side's change and one where they meet. When a check
   fails, run it on each side's tip as well: fix failures the resolution caused, and report failures already present
   on a side without fixing them.
7. Continue the operation (`git merge --continue`, `git rebase --continue`, ...) only when the user asked for the
   merge or rebase; in a rebase, repeat steps 2 to 6 for each stop. Otherwise stop with everything staged.
8. Report each resolved conflict and how both intentions survived, the checks and their results, and any failure
   that came from a side.
