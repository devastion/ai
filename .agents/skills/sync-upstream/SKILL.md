---
name: sync-upstream
description: Move the workspace to a newer Pi release from npm and carry the fork patches onto it. Use for any upgrade of `@earendil-works/pi-*` in this repository, instead of the generic upgrade skill.
---

# Sync with a new Pi release

Pi comes from npm, and pnpm applies the fork patches (`patches/`) at install time. A patch fits one release only, so a
sync installs the new release unpatched, re-applies the old patch to it, and commits the result as the new release's
patch.

1. Choose the version: `vp pm view @earendil-works/pi-coding-agent version` (latest), and read the new entries of its
   `CHANGELOG.md` for changes to the patched files (`apps/docs/development/fork-patches.md`).
2. Bump: `scripts/bump-pi-version.ts <X.Y.Z>`. It sets the catalog entry, the peer pins, and `typebox` and `pi-tui`
   (that release's own), drops the old release's `pi-coding-agent` `patchedDependencies` entry (the old patch file
   stays), and installs.
3. Re-apply the old patch:

   ```bash
   .agents/skills/sync-upstream/scripts/reapply-patch.sh <X.Y.Z>
   ```

   `scripts/reapply-patch.sh` runs `vp pm patch` for the new release, applies the one old patch in `patches/` with
   `patch -p1` into `node_modules/.pnpm_patches/@earendil-works/pi-coding-agent@<X.Y.Z>`, and lists each hunk that no
   longer fits (`<file>.rej`, exit 1): make that change by hand in `<file>`, then delete the `.rej` (and any `.orig`).
   Classify new upstream code that joins paths onto `getAgentDir()` (the `xdg-dirs` entry's "On sync" command), and
   `node --check` each changed `.js`.

4. From the repo root: `vp pm patch-commit 'node_modules/.pnpm_patches/@earendil-works/pi-coding-agent@<X.Y.Z>'`, then
   `git rm patches/@earendil-works__pi-coding-agent@<old>.patch`.
5. If another patched package (`patchedDependencies` in `pnpm-workspace.yaml`) changed version, carry its patch the same
   way by hand: delete its `patchedDependencies` line, run `vp install`, `vp pm patch <package>@<new>`, apply the old
   patch with `patch -p1` in the printed folder (its entry's "On sync" says what to recheck), `vp pm patch-commit
   '<folder>'`, then `git rm` the old patch. pi-tui has no patch; still check the vim editor internals listed in
   `apps/docs/development/internals.md` (Vim mode).
6. Update the `(Pi <version>)` mentions in `apps/docs/extensions/*.md` (`grep -rn '(Pi [0-9]' apps/docs/extensions`).
7. Check: `../fork-patch/scripts/check.sh`, `vp run check`, `vp test`, then `../build-and-verify/scripts/run.sh`.
8. Add the row to `references/version-matrix.md`, and commit the bump, the new patch, the removed one and the matrix as
   one change.

## Checklist

- [ ] `scripts/bump-pi-version.ts` ran for the new version
- [ ] No `.rej` left; new `getAgentDir()` joins classified
- [ ] New patch committed with `vp pm patch-commit`; old patch removed (other patched packages' too, when they moved)
- [ ] `(Pi <version>)` mentions in the extension pages updated
- [ ] `../fork-patch/scripts/check.sh`, `vp run check`, `vp test` and build-and-verify pass
- [ ] Version matrix row added; committed as one change
