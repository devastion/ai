---
name: fork-patch
description: Change the Pi fork in vendor/pi as a tracked patch on the brand branch with a Fork-Patch trailer and a docs/fork-patches.md entry; use only for what an extension cannot do.
---

# Make a fork patch

1. Decide: read `references/extension-or-patch.md`. If an extension can do it, use `../add-extension/SKILL.md`.
2. Check upstream first: Pi issues (`https://github.com/earendil-works/pi/issues`), newer Pi and Pi-Bolt tags. Prefer
   syncing (`../sync-upstream/SKILL.md`) over patching what is already fixed.
3. Start:

   ```bash
   .agents/skills/fork-patch/scripts/start.sh <id> "<title>"
   ```

   `scripts/start.sh` checks that vendor/pi is on a clean `brand` and that `<id>` is new, appends
   `templates/patch-entry.md` to `docs/fork-patches.md`, and prints the trailer.

4. Edit in `vendor/pi`:
   - Smallest diff; match upstream style (tabs, double quotes, `.ts` imports); do not reformat untouched lines.
   - Read user directories through the resolvers in `vendor/pi/packages/coding-agent/src/config.ts`.
   - One commit per logical change, conventional message, ending with the trailer:

     ```bash
     git -C vendor/pi commit -m "fix(coding-agent): <what>" -m "<why>" -m "Fork-Patch: <id>"
     ```

   - Several commits may share an id. Refer to patches by id, never by SHA (syncs rewrite SHAs).
   - Type-check: `(cd vendor/pi/packages/coding-agent && ../../node_modules/.bin/tsc -p tsconfig.build.json --noEmit)`.
5. Run `.agents/skills/fork-patch/scripts/check.sh`. `scripts/check.sh` checks whitespace, prints the diff stat against
   the base tag, and checks that every commit has a trailer and that ids and headings match both ways.
6. Fill in the `docs/fork-patches.md` entry: why, files, commits, expected conflicts, how to verify.
7. Build and verify: `../build-and-verify/SKILL.md`.
8. Commit the pointer and the doc in the monorepo, and ask before pushing the brand branch:
   `references/submodule-commits.md`.

## Checklist

- [ ] An extension cannot do it; upstream has not fixed it
- [ ] `scripts/start.sh` ran; entry filled in
- [ ] Every commit ends with `Fork-Patch: <id>`
- [ ] `scripts/check.sh` passes
- [ ] build-and-verify passes
- [ ] Pointer and doc committed in the monorepo; push approved or not done
