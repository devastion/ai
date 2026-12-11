---
name: sync-upstream
description: Move the fork to a newer Pi release by rebasing the brand branch onto the Pi-Bolt release that pins it; use when upgrading Pi or Pi-Bolt.
---

# Sync with a new Pi release

`brand` (vendor/pi) is based on Pi-Bolt's tree, so a sync moves to a Pi-Bolt release tag. Never push without approval.

1. Choose the Pi tag (`https://github.com/earendil-works/pi/releases`). It needs a Pi-Bolt release that pins it.
2. Preflight:

   ```bash
   .agents/skills/sync-upstream/scripts/preflight.sh v<X.Y.Z>
   ```

   `scripts/preflight.sh` checks the tag upstream, finds the newest Pi-Bolt tag whose `vendor/pi-bolt/sources.json` pins it, checks
   `profiles/pi-<X.Y.Z>` at that tag and that both submodules are clean. It prints the Pi-Bolt tag.

3. Rebase:

   ```bash
   scripts/sync-upstream.sh bolt-v<A.B.C>
   ```

   On a conflict, resolve with the "Expected conflicts on rebase" notes in `docs/fork-patches.md`, then
   `git -C vendor/pi add <files> && git -C vendor/pi rebase --continue`. Classify any new upstream code that joins paths
   onto `getAgentDir()` (see the `xdg-dirs` entry).

4. Bump the Pi-Bolt submodule:

   ```bash
   git -C vendor/pi-bolt fetch origin tag bolt-v<A.B.C> --no-tags
   git -C vendor/pi-bolt checkout bolt-v<A.B.C>
   ```

5. Rebuild and verify: `.agents/skills/sync-upstream/scripts/finish.sh <X.Y.Z>`. `scripts/finish.sh` runs
   `scripts/bump-pi-version.sh` and `../build-and-verify/scripts/run.sh`.
6. Refresh the informational SHAs in `docs/fork-patches.md`, then run `.agents/skills/fork-patch/scripts/check.sh`.
7. Add a row to `references/version-matrix.md`.
8. Commit in the monorepo (submodule pointers, docs, peer versions). Ask before `git -C vendor/pi push --force-with-lease origin brand`.

## Checklist

- [ ] `scripts/preflight.sh` passed and named the Pi-Bolt tag
- [ ] Rebase done, conflicts resolved per `docs/fork-patches.md`
- [ ] vendor/pi-bolt at the same tag
- [ ] `scripts/finish.sh` passed
- [ ] SHAs refreshed, `../fork-patch/scripts/check.sh` passed
- [ ] `references/version-matrix.md` row added
- [ ] Push approved by the user (or not pushed)
