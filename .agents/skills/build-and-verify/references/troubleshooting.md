# Troubleshooting

Symptom → cause → fix. `scripts/run.sh` prints an entry when its `Match:` pattern (extended regex) is in the failing log.

### Deploy fails with "Broken lockfile: no entry for ...@file:"

Match: `ERR_PNPM_LOCKFILE_MISSING_DEPENDENCY|Broken lockfile`

- Cause: an injected extension's peer resolved to the root's Pi, which `pnpm deploy` then tries to map.
- Fix: keep `resolvePeersFromWorkspaceRoot: false` and `autoInstallPeers: false`; `packages/plugins` gets Pi's types from
  the root's catalog dev dependency, not its own.

### agent.config.ts rejected

Match: `error: agent.config.ts: `

- Cause: `apps/agents/scripts/resolve-config.ts` found an invalid value; the message names the field (`agents[1].configDir`,
  `defaults.extensions[0]`, `agents[0].extensionSettings.plan-mode.enabled`).
- Fix: correct that field. Names are kebab-case and unique; `configDir` starts with `.`, has no `/`, is not `.pi`, and its
  XDG name (without the dot) is unique; every extension is a dependency of
  `packages/plugins/package.json`; `extensionSettings` keys are first-party extensions the agent ships, and pass their schema.

### Stale plugins manifest

Match: `packages/plugins/plugins.ts is stale`

- Cause: `packages/plugins/package.json` dependencies changed and the generated manifest was not regenerated (or it was
  edited by hand).
- Fix: `node apps/agents/scripts/gen-plugins.ts --all`. Never edit the file.

### Stock Bun missing or too old

Match: `stock Bun not found|stock Bun .* is older than|missing: [^ ]*bun`

- Cause: `scripts/build-bin.ts` compiles every agent with stock Bun.
- Fix: install Bun ≥ 1.4.2 (1.4.4 is known to work) or set `BUN_BIN` to its path.

### Type stripping refused under node_modules

Match: `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`

- Cause: a workspace package was injected (copied under `node_modules/.pnpm`) instead of linked, so Node will not run its
  `.ts`. pnpm injects a workspace package when one of its peer dependencies resolves in the consumer, as with a
  `@devastion/config` that declares peers.
- Fix: keep `@devastion/config` without peer dependencies (Pi provides `typebox` and Pi at runtime; its dev dependencies
  give the types), then `vp install`. The helpers run with plain `node` (AGENTS.md, Commands, exception 3); do not switch them to
  `bun` without the user's approval.

Config, type, patch and runtime entries: `troubleshooting-runtime.md`.
