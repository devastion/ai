# Troubleshooting

Symptom → cause → fix. `scripts/run.sh` prints an entry when its `Match:` pattern (extended regex) is in the failing log.

### Deploy fails with "Broken lockfile: no entry for ...@file:"

Match: `ERR_PNPM_LOCKFILE_MISSING_DEPENDENCY|Broken lockfile`

- Cause: an injected extension's peer resolved to the root's Pi, which `pnpm deploy` then tries to map.
- Fix: keep `resolvePeersFromWorkspaceRoot: false` and `autoInstallPeers: false`; `packages/plugins` gets Pi's types from
  the root's catalog dev dependency, not its own.

### XDG matrix: wrong config dir

Match: `FAIL .*(resolved directories|files only in|no ~/)`

- Cause: Pi code joins a path onto `getAgentDir()`/`agentDir` for data, state or cache (new upstream code the `xdg-dirs`
  patch does not cover), or the binary read another product's environment (`PI_PACKAGE_DIR`, `PI_CODING_AGENT_DIR` from a
  running pi session).
- Fix: reroute the caller (fork-patch skill, id `xdg-dirs`); `scripts/verify-bin.ts` already runs every case in a clean environment.

### agent.config.ts rejected

Match: `error: agent.config.ts: `

- Cause: `apps/agents/scripts/resolve-config.ts` found an invalid value; the message names the field (`agents[1].configDir`,
  `defaults.extensions[0]`, `agents[0].extensionSettings.hello-world.greeting`).
- Fix: correct that field. Names are kebab-case and unique; `configDir` starts with `.`, has no `/`, is not `.pi`, and its
  XDG name (without the dot) is unique; every extension is a dependency of
  `packages/plugins/package.json`; `extensionSettings` keys are first-party extensions the agent ships, and pass their schema.

### Stale plugins manifest

Match: `packages/plugins/plugins.ts is stale`

- Cause: `packages/plugins/package.json` dependencies changed and the generated manifest was not regenerated (or it was
  edited by hand).
- Fix: `node apps/agents/scripts/gen-plugins.ts --all`. Never edit the file.

### Stock Bun missing or too old

Match: `stock Bun not found|stock Bun .* is older than|missing: stock Bun`

- Cause: `scripts/build-bin.ts` compiles every agent with stock Bun.
- Fix: install Bun ≥ 1.4.2 (1.4.4 is known to work) or set `BUN_BIN` to its path.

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

### Interactive startup shows an error

Match: `FAIL interactive startup`

- Cause: something the interactive UI loads at startup failed; print and RPC mode never load it, so only this check sees
  it. `Failed to load theme "<name>"`: the bundled `settings.json` names a theme Pi applies before the `resources`
  extension registers `themes/` (in `resources_discover`). `the editor never showed`: a dialog (project trust, a
  sign-in, a first-run intro) covers the screen; the detail prints it.
- Fix: for a theme, make it resolvable when settings load (not only through `resources_discover`); for a dialog, start
  from settings that answer it (`TUI_SETTINGS` in `tools/harness/src/sandbox.ts`) or a directory that is not a project.
- Theme detail: `InteractiveMode` registers themes again once extensions are bound (`setRegisteredThemes` in
  `dist/modes/interactive/interactive-mode.js`, after `bindExtensions`) but never re-applies the settings theme that
  failed earlier. A `themes` entry in the bundled settings does not help: relative paths resolve against the user's
  config dir, not the binary.

### Bundled skill or prompt template missing

Match: `FAIL bundled resources: all`

- Cause: Pi skips a `SKILL.md` with malformed frontmatter or no description without a warning (an unquoted `: ` in a
  description is the usual one); or the build did not copy the file beside the binary.
- Fix: `vp run check:resources` names the file and the problem. If it passes, check `apps/agents/dist/<name>/skills/`
  and `prompts/` for the file, then `BUNDLED_RESOURCES` in `scripts/build-bin.ts`.

### Prompt template shadowed by an extension command

Match: `FAIL bundled resources: no prompt template`

- Cause: an extension registers a command with a prompt template's name; the command runs instead of the template.
- Fix: rename the template in `prompts/` (or the command, if the template is the established name). Pi's built-in
  commands (`/changelog`, `/compact`, ...) are not checked here: keep template names off them too.
