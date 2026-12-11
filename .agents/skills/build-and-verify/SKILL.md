---
name: build-and-verify
description: Build the branded binary with Pi-Bolt and run the binary checks; use after any change to the build, extensions, brand config or vendor/.
---

# Build and verify

Run it after any change to `scripts/`, `packages/`, `brand.config.json`, `pnpm-workspace.yaml` or `vendor/`.

1. Run everything:

   ```bash
   .agents/skills/build-and-verify/scripts/run.sh            # full run
   .agents/skills/build-and-verify/scripts/run.sh --skip-install
   .agents/skills/build-and-verify/scripts/run.sh --stable   # stock Bun, no AOT (fallback)
   ```

   `scripts/run.sh` does: preflight (tools, Node.js ≥ 22.19, submodules at the recorded commits,
   `scripts/apply-brand.sh --check`, a fork build if `vendor/pi/packages/coding-agent/dist` is missing), then
   `vp install --frozen-lockfile`, `vp run check`, `scripts/build-bin.sh`, `scripts/verify-bin.sh`.

2. Read the output. Each step prints `==> <step>`; logs are in `.stage/logs/<step>.log`. `scripts/verify-bin.sh` (repo root) prints one
   `PASS`/`FAIL` line per check (image registered, branding, XDG matrix, `/hello`, permissions).
3. On failure, `scripts/run.sh` prints the failing step, the last 40 lines of its log (plus
   `vendor/pi-bolt/.work/prepare-pi.log` for the build) and the matching entries of `references/troubleshooting.md`.
   Triage:
   1. Apply the matching entry's fix.
   2. No match: read `references/troubleshooting.md` and `references/pi-bolt.md`, then the Pi-Bolt docs they point to.
   3. Rerun from the failed step: `scripts/build-bin.sh` or `scripts/verify-bin.sh` alone.
   4. Do not weaken a check or switch to `--stable` without the user's approval.
4. Check startup by hand when a change touches extensions: run `apps/cli/dist/<name>` and look for the extension in the
   startup list.

## Checklist

- [ ] `scripts/run.sh` ends with `==> all steps passed`
- [ ] Every `scripts/verify-bin.sh` line is `PASS`
- [ ] New troubleshooting knowledge added to `references/troubleshooting.md` (with a `Match:` pattern)
