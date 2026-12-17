# Git bisect without disturbing the current checkout

Resolve both endpoints to commit IDs and check ancestry, shallow history,
existing worktrees and any ongoing bisect. Never reset someone else's session.
Agree on the exact check, time and revision budget, failure signature and
cleanup. Historical builds can execute untrusted code; a worktree is not a
sandbox. Use an isolated environment without credentials or production access.

After approval, use a unique disposable path outside the checkout. Run all
revision-changing commands there. Keep the approved predicate outside the tree.

```sh
git worktree add --detach "$scratch" "$bad"
git -C "$scratch" bisect start "$bad" "$good" --
git -C "$scratch" bisect run "$predicate"
git -C "$scratch" bisect log
```

Before starting the search, reproduce the bad and good endpoints independently
in isolation. A predicate returns 0 for good, 1 for the specific failure, 125
for untestable and 128 or greater to abort. Map setup errors explicitly: Git
otherwise treats most nonzero exits, including command-not-found, as bad.
Use manual classification if an automatic result is unreliable.

Keep the log and list ambiguous skipped neighbors. Inspect the accused change
against its parents, including both sides of merges. Stop if history is not
monotonic. In cleanup, reset only this bisect, inspect the scratch worktree and
remove only the owned clean worktree with `git worktree remove`. Report leftovers
rather than force removal, pruning, cleaning or stashing user data.
