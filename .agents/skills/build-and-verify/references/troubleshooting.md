# Troubleshooting

Symptom → cause → fix. `scripts/run.sh` prints an entry when its `Match:` pattern (extended regex) is in the failing log.

### Symlink in .stage/plugins

Match: `symlinks in .stage/plugins`

- Cause: the deploy linked a package instead of copying it. Pi-Bolt copies the plugins with `rsync -a`, which keeps links,
  and they break in the copy. Usually a peer dependency was installed (and its `.bin` link created).
- Fix: keep `autoInstallPeers: false` and `injectWorkspacePackages: true` in `pnpm-workspace.yaml`; keep
  `--node-linker hoisted` in `scripts/build-bin.ts`; never list `@earendil-works/pi-*` in an extension's `dependencies`.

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
- Fix: `scripts/build-bin.ts` fetches `bolt-v$(cat vendor/pi-bolt/VERSION)`; rerun it. Delete `vendor/pi-bolt/.work/runtime`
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
- Fix: avoid `bun:ffi` in extensions; otherwise build with `--jit on` (add it to `scripts/build-bin.ts` deliberately).

### XDG matrix: wrong config dir

Match: `FAIL .*(resolved directories|files only in|no ~/)`

- Cause: a fork caller joins a path onto `getAgentDir()`/`agentDir` for data, state or cache, or the binary read another
  product's environment (`PI_PACKAGE_DIR`, `PI_CODING_AGENT_DIR` from a running pi session).
- Fix: reroute the caller (fork-patch skill, id `xdg-dirs`); `scripts/verify-bin.ts` already runs every case in a clean environment.

### agent.config.ts rejected

Match: `error: agent.config.ts: `

- Cause: `apps/agents/scripts/resolve-config.ts` found an invalid value; the message names the field (`agents[1].configDir`,
  `defaults.extensions[0]`, `agents[0].extensionSettings.hello-world.greeting`).
- Fix: correct that field. Names are kebab-case and unique; `configDir` starts with `.`, has no `/`, is not `.pi`, and its
  XDG name (without the dot) is unique; `runtime` is `"pi"` or `"pi-bolt"`; every extension is a dependency of
  `packages/plugins/package.json`; `extensionSettings` keys are first-party extensions the agent ships, and pass their schema.

### Stale plugins manifest

Match: `packages/plugins/plugins.ts is stale`

- Cause: `packages/plugins/package.json` dependencies changed and the generated manifest was not regenerated (or it was
  edited by hand).
- Fix: `node apps/agents/scripts/gen-plugins.ts --all`. Never edit the file.

### Stock Bun missing or too old

Match: `stock Bun not found|stock Bun .* is older than|missing: stock Bun`

- Cause: an agent has `runtime: "pi"`, which builds with stock Bun (`build-pi.sh --stable`).
- Fix: install Bun ≥ 1.4.2 (Pi-Bolt's CI uses 1.4.2; 1.4.4 is known to work) or set `PIBOLT_STABLE_BUN` to its path. Do
  not switch the agent to `pi-bolt` without the user's approval.

### Type stripping refused under node_modules

Match: `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`

- Cause: a workspace package was injected (copied under `node_modules/.pnpm`) instead of linked, so Node will not run its
  `.ts`. pnpm injects a workspace package when one of its peer dependencies resolves in the consumer, as with a
  `@devastion/config` that declares peers.
- Fix: keep `@devastion/config` without peer dependencies (Pi provides `typebox` and Pi at runtime; its dev dependencies
  give the types), then `vp install`. The helpers run with plain `node` (AGENTS.md, Commands, exception 4); do not switch them to
  `bun` without the user's approval.

### Invalid extensions.json

Match: `FAIL extensions\.json|invalid JSON at line|must be string; |unknown key "`

- Cause: an `extensions.json` layer (bundled, user or project) has a value its extension's schema rejects, or a syntax
  error. The warning names the file and the JSON path (or line and column); the layer's last valid value stays in use.
- Fix: correct the file. A `verify-bin.ts` FAIL here is a regression in `packages/config/src/extension.ts` or the
  extension's `src/config.ts`.

### Branding not applied (frozen into the binary)

Match: `FAIL --help names|FAIL output package.json branded`

- Cause: the binary did not take `piConfig` from its output `package.json`: `scripts/build-bin.ts` did not brand it, or a
  Pi-Bolt release froze `APP_NAME` / `CONFIG_DIR_NAME` into the prebuilt heap.
- Fix: check `apps/agents/dist/<name>/package.json`. If it is branded and the binary still says `pi`/`pi-bolt`, switch to
  the overlay build described at the end of `references/pi-bolt.md`.

### The build changed vendor/pi

Match: `the build changed vendor/pi`

- Cause: a build step wrote into the fork (an interrupted build-pi.sh leaves `packages/coding-agent/.pibolt-plugins`).
- Fix: `git -C vendor/pi status`, remove the stray files (never the fork patches), rebuild.

### Types not found for @earendil-works/pi-coding-agent

Match: `Cannot find module '@earendil-works/pi-coding-agent'|has no exported member '(getConfigDir|getDataDir|getStateDir|getCacheDir|APP_NAME)'`

- Cause: the fork's `dist/*.d.ts` is missing or stale; the `link:` dependency resolves to it.
- Fix: `PIBOLT_PI="$PWD/vendor/pi" vendor/pi-bolt/scripts/prepare-pi.sh`, then `vp run check`.

### Pi's sources changed since it was built

Match: `sources changed since it was built`

- Cause: `vendor/pi` sources are newer than its `dist`.
- Fix: rerun `scripts/build-bin.ts` (it rebuilds the fork first).

### No pi-bin.hot

Match: `no pi-bin.hot`

- Cause: Pi-Bolt's `darwin_hot_pages.py` drives the new binary with `PI_CODING_AGENT_DIR`; a fork that carries a brand
  name ignores it, so the scripted session never answers. With the fork on upstream's `piConfig` (branding on the output)
  it works; only cold-start read-ahead is lost otherwise, and the build continues.
- Fix: keep branding off the fork (`docs/fork-patches.md`, `brand-config`).
