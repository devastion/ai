# Committing with submodules

A monorepo commit records each submodule as a commit SHA. Commit inside the submodule first, so the pointer names a
commit that exists:

1. In `vendor/pi`: commit on the brand branch (every commit ends with its `Fork-Patch: <id>` trailer). A sync has
   already rewritten the branch, so there is nothing to commit there.
2. In the monorepo: stage the pointers that moved (`git add vendor/pi vendor/pi-bolt`) together with the files that
   describe them (`docs/fork-patches.md`, version bumps, `references/version-matrix.md`), and commit them as one change.
3. Push only with the user's approval, and push the brand branch before the monorepo: a pushed pointer to an unpushed
   commit breaks every fresh clone. After a sync the brand branch needs `git -C vendor/pi push --force-with-lease origin brand`.

`vendor/pi-bolt` is only ever moved to a Pi-Bolt release tag; it has no commits of ours.
