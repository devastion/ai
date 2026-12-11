# Troubleshooting: config, types and runtime

Symptom → cause → fix, continued from `troubleshooting.md`. `scripts/run.sh` prints an entry when its `Match:`
pattern (extended regex) is in the failing log.

### Invalid extensions.json

Match: `invalid JSON at line|must be string; |unknown key "`

- Cause: an `extensions.json` layer (bundled, user or project) has a value its extension's schema rejects, or a syntax
  error. The warning names the file and the JSON path (or line and column); the layer's last valid value stays in use.
- Fix: correct the file.

### Branding not applied

Match: `FAIL --help names|FAIL output package.json branded`

- Cause: the binary did not take `piConfig` from its output `package.json` (Pi reads it beside the executable,
  `getPackageDir()`): `scripts/build-bin.ts` did not brand it, or `PI_PACKAGE_DIR` pointed elsewhere.
- Fix: check `apps/agents/dist/<name>/package.json`, and run the binary in a clean environment.

### Types not found for @earendil-works/pi-coding-agent

Match: `Cannot find module '@earendil-works/pi-coding-agent'|has no exported member '(getConfigDir|getDataDir|getStateDir|getCacheDir|APP_NAME)'`

- Cause: Pi is installed without the fork patches (the `.d.ts` exports come from `xdg-dirs`): `vp install` did not run,
  or `patchedDependencies` in `pnpm-workspace.yaml` does not name the installed version.
- Fix: `vp install`, then `.agents/skills/fork-patch/scripts/check.sh`.

### The build compiled in Pi's unpatched dist/bundle

Match: `unpatched dist/bundle`

- Cause: something imports Pi's `dist/bundle/` (the npm package's `bin`, or a deep import), a second copy of Pi without
  the fork patches.
- Fix: import Pi through `@earendil-works/pi-coding-agent` or the `dist/` files `scripts/build-bin.ts` names.

### The fork patch does not apply

Match: `ERR_PNPM_PATCH_FAILED|Could not apply patch|patch.*failed`

- Cause: the patch file does not fit the installed Pi (edited by hand, or a version bump without a sync).
- Fix: regenerate it with the fork-patch skill, or follow the sync-upstream skill for a new version.

Startup and resource entries: `troubleshooting-startup.md`.
