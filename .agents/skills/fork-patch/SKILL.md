---
name: fork-patch
description: Change the installed Pi through its pnpm patch (patches/) with an apps/docs/development/fork-patches.md entry per id. Use only for what an extension cannot do.
---

# Make a fork patch

Pi comes from npm (`@earendil-works/pi-coding-agent`, a catalog dependency); pnpm applies
`patches/@earendil-works__pi-coding-agent@<version>.patch` at install time. The patch edits the published `dist/`, so a
change is to compiled JavaScript and its `.d.ts`.

Other packages get their own patch file (Pi's TUI would be `patches/@earendil-works__pi-tui@<version>.patch`), as the
compiled-in third-party extensions do (`pi-web-access`, `@ff-labs/pi-fff`, `context-mode`). `scripts/start.sh` handles only
`pi-coding-agent`: for another package, add the entry from `templates/patch-entry.md` by hand and run
`vp pm patch <pkg>@<version>` (the version pinned in `pnpm-workspace.yaml`), then continue from step 4.

1. Follow the primitive-check skill (`../primitive-check/SKILL.md`), then decide: read `references/extension-or-patch.md`. If an extension can do it,
   use `../add-extension/SKILL.md`.
2. Check upstream first: Pi issues (`https://github.com/earendil-works/pi/issues`) and newer Pi releases. Prefer syncing
   (`../sync-upstream/SKILL.md`) over patching what is already fixed.
3. Start:

   ```bash
   .agents/skills/fork-patch/scripts/start.sh <id>
   ```

   `scripts/start.sh` appends `templates/patch-entry.md` to `apps/docs/development/fork-patches.md` for a new id (an existing id edits it),
   then runs `vp pm patch`, which copies Pi with the current patch applied into a folder it prints.

4. Edit in that folder:
   - Change `dist/**/*.js`, and the matching `.d.ts` for anything extensions see (exports, signatures). Leave
     `dist/bundle/` alone: the build never uses it, and fails if it does.
   - Smallest diff; match the compiled style (4 spaces, double quotes, `.js` imports in `.js`, `.ts` in `.d.ts`).
   - Read user directories through the resolvers in `dist/config.js`.
   - `node --check <file>` each changed `.js`.
5. Commit the patch: `vp pm patch-commit '<folder>'`. It rewrites the patch file and reinstalls.
6. Fill in the `apps/docs/development/fork-patches.md` entry: why, the files (with the functions this id changes), how to verify.
7. Run `.agents/skills/fork-patch/scripts/check.sh`: the install applies the patch, and the entries and the patched files
   match both ways.
8. `vp run check` (type checks read the patched `.d.ts`), then build and verify: `../build-and-verify/SKILL.md`.

## Checklist

- [ ] Primitive check done; an extension cannot do it; upstream has not fixed it
- [ ] `vp pm patch-commit` ran; `apps/docs/development/fork-patches.md` entry filled in
- [ ] `scripts/check.sh` passes
- [ ] `vp run check` and build-and-verify pass
