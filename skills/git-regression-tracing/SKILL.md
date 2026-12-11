---
name: git-regression-tracing
description: Find the first Git commit where a behaviour that used to work starts failing, by bisecting a known-good to known-bad range. Use when the user asks which commit or release broke something, to bisect a regression, or to narrow down when a failure was introduced.
---

# git-regression-tracing

Keep the user's checkout, branch, staging area and stash as they are: change revisions only in a separate worktree
(`git worktree add --detach <dir> <commit>`), and remove it when done.

1. Resolve the good and bad endpoints to commit IDs. Check that the good commit is an ancestor of the bad one
   (`git merge-base --is-ancestor <good> <bad>`); if the histories diverge, explain the history and ask which range to
   trace. Done when both IDs and their relation are known.
2. Define one check that tells the expected behaviour from the reported failure: a command with its inputs, runtime
   and settings. Run it at both endpoints; the good one must pass and the bad one fail, or there is nothing to bisect
   yet. Done when both results are recorded.
3. Narrow the range with `git bisect` in the separate worktree, or test midpoints by hand. When the check is a script,
   run `bash <this skill's directory>/scripts/bisect.sh <good> <bad> <check> [args...]`: it repeats step 2's endpoint
   runs, bisects in a temporary worktree it removes afterwards, and prints the first bad commit and each step. Keep
   the check outside the repository (older commits lack new files), exiting 0 when good, 125 when it cannot test, other
   when bad, and have it set up what a clean checkout needs. Mark a revision that cannot build or set up as skipped (`git bisect skip`), never as good or bad,
   and keep a flaky result apart from a real failure by rerunning it. Done when one first failing commit remains, or
   the range cannot shrink further.
4. Confirm the candidate: rerun the check there and on its parent. Read its diff and separate the confirmed behaviour
   change from the cause you infer from the code.
5. Run `git bisect reset` and remove the worktree; check `git status` in the user's checkout shows what it showed
   before.
6. Report the endpoints, the exact check, the first failing commit (or the remaining range and why it stopped), the
   skipped revisions, and whether the cause is confirmed or inferred.
