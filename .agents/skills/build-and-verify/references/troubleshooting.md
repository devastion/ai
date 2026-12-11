# Troubleshooting

Symptom → cause → fix. `scripts/run.sh` prints an entry when its `Match:` pattern (extended regex) is in the failing log.

### Symlink in .stage/plugins

Match: `symlinks in .stage/plugins`

- Cause: the deploy linked a package instead of copying it. Pi-Bolt copies the plugins with `rsync -a`, which keeps links,
  and they break in the copy. Usually a peer dependency was installed (and its `.bin` link created).
- Fix: keep `autoInstallPeers: false` and `injectWorkspacePackages: true` in `pnpm-workspace.yaml`; keep
  `--node-linker hoisted` in `scripts/build-bin.sh`; never list `@earendil-works/pi-*` in an extension's `dependencies`.

### Deploy fails with "Broken lockfile: no entry for ...@file:"

Match: `ERR_PNPM_LOCKFILE_MISSING_DEPENDENCY|Broken lockfile`

- Cause: an injected extension's peer resolved to the `link:` target, which `pnpm deploy` cannot map.
- Fix: keep `resolvePeersFromWorkspaceRoot: false`; `packages/plugins` gets Pi's types from the root `link:` dev dependency,
  not its own.

### Missing training profile

Match: `no training profile|profiles/pi-[0-9.]+.*not found|without a profile`

- Cause: `vendor/pi-bolt/profiles/pi-<version>` does not exist for the fork's Pi version.
- Fix: use a Pi-Bolt tag that has the profile (`.agents/skills/sync-upstream/scripts/preflight.sh <pi-tag>`), or record one
  (`vendor/pi-bolt/docs/BUILDING.md`, "Training profiles").

### Outdated or wrong runtime

Match: `checksums at .* are not those of|RUNTIME_STAMP|signature of .* does not verify|runtime stamp`

- Cause: `.work/runtime/bun` belongs to another Pi-Bolt release, or the download is not the release's.
- Fix: `scripts/build-bin.sh` fetches `bolt-v$(cat vendor/pi-bolt/VERSION)`; rerun it. Delete `vendor/pi-bolt/.work/runtime`
  if it persists.

### Provider catalog module missing

Match: `catalog\.generated|Cannot find module .*providers/|check:model-data|generate-catalog-modules`

- Cause: Pi's model catalog modules were not generated (`npm run build:offline` writes them from
  `packages/ai/src/providers/data`).
- Fix: rerun `PIBOLT_PI="$PWD/vendor/pi" vendor/pi-bolt/scripts/prepare-pi.sh` and read `vendor/pi-bolt/.work/prepare-pi.log`.

### Function too big for the AOT compiler

Match: `bigger than maximumAOTCandidateBytecodeSize`

- Cause: one module's top-level code is over 256 KB of bytecode: a plugin with a big literal, or a Pi tree Pi-Bolt did not
  restructure (upstream Pi failed this way, so `brand` is based on Pi-Bolt's tree).
- Fix: split the plugin's data, or see `vendor/pi-bolt/docs/PLUGINS.md` ("Troubleshooting") for the size override.

### bun:ffi or code loaded at run time in a JIT-off build

Match: `bun:ffi|JIT is off|jit.*off.*ffi`

- Cause: the default build has the JIT off; FFI and heavy run-time-loaded code need it.
- Fix: avoid `bun:ffi` in extensions; otherwise build with `--jit on` (add it to `scripts/build-bin.sh` deliberately).

### XDG matrix: wrong config dir

Match: `FAIL .*(resolved directories|files only in|no ~/)`

- Cause: a fork caller joins a path onto `getAgentDir()`/`agentDir` for data, state or cache, or the binary read another
  product's environment (`PI_PACKAGE_DIR`, `PI_CODING_AGENT_DIR` from a running pi session).
- Fix: reroute the caller (fork-patch skill, id `xdg-dirs`); `scripts/verify-bin.sh` already runs every case with `env -i`.

### Brand out of sync

Match: `out of sync: run scripts/apply-brand.sh`

- Cause: `brand.config.json` changed and `vendor/pi` was not updated.
- Fix: `scripts/apply-brand.sh`, then commit it on `brand` with `Fork-Patch: brand-config`.

### Types not found for @earendil-works/pi-coding-agent

Match: `Cannot find module '@earendil-works/pi-coding-agent'|has no exported member '(getConfigDir|getDataDir|getStateDir|getCacheDir|APP_NAME)'`

- Cause: the fork's `dist/*.d.ts` is missing or stale; the `link:` dependency resolves to it.
- Fix: `PIBOLT_PI="$PWD/vendor/pi" vendor/pi-bolt/scripts/prepare-pi.sh`, then `vp run check`.

### Pi's sources changed since it was built

Match: `sources changed since it was built`

- Cause: `vendor/pi` sources are newer than its `dist`.
- Fix: rerun `scripts/build-bin.sh` (it rebuilds the fork first).

### No pi-bin.hot

Match: `no pi-bin.hot`

- Cause: Pi-Bolt's `darwin_hot_pages.py` drives the new binary with `PI_CODING_AGENT_DIR`, which a branded binary ignores,
  so its scripted session never answers. Only cold-start read-ahead is lost; the build continues.
- Fix: none needed.
