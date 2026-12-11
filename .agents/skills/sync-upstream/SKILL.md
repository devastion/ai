---
name: sync-upstream
description: Move the fork to a newer Pi release by rebasing the brand branch onto the Pi-Bolt release that pins it; use when upgrading Pi or Pi-Bolt.
---

# Sync with a new Pi release

The brand branch (vendor/pi) is based on Pi-Bolt's tree (`docs/adr/0001-brand-branch-on-pi-bolt-tree.md`), so a sync
moves to a Pi-Bolt release tag. Never push without approval.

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

4. Finish: `.agents/skills/sync-upstream/scripts/finish.sh bolt-v<A.B.C>`. `scripts/finish.sh` checks out vendor/pi-bolt
   at the tag, runs `scripts/bump-pi-version.ts` and `../build-and-verify/scripts/run.sh`, refreshes the SHAs in
   `docs/fork-patches.md` (`scripts/refresh-shas.sh`), runs `../fork-patch/scripts/check.sh` and adds the row to
   `references/version-matrix.md`. It ends with `==> sync finished`; if it lists unmapped SHAs, edit those by hand.
5. Commit in the monorepo (submodule pointers, docs, peer versions) as `../fork-patch/references/submodule-commits.md`
   describes. Ask before `git -C vendor/pi push --force-with-lease origin brand`.

## Checklist

- [ ] `scripts/preflight.sh` passed and named the Pi-Bolt tag
- [ ] Rebase done, conflicts resolved per `docs/fork-patches.md`
- [ ] `scripts/finish.sh` ended with `==> sync finished` (unmapped SHAs edited by hand)
- [ ] Pointers and docs committed in the monorepo
- [ ] Push approved by the user (or not pushed)
