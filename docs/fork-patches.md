# Fork patches

Every change on the `brand` branch of `vendor/pi`. Each commit carries a `Fork-Patch: <id>` trailer; each id has one
section here. Ids are stable; SHAs are informational and change on every `scripts/sync-upstream.sh`.

**Base:** Pi-Bolt `bolt-v1.4.1` (Pi `v1.9.0` plus Pi-Bolt's patches), the same tag `vendor/pi-bolt` is checked out at.
`brand` was first based on upstream Pi `v1.9.0`; Pi-Bolt's AOT compiler refused upstream Pi's top-level code (over 800 KB
of bytecode in one function, the limit is 256 KB), which Pi-Bolt's own tree splits up.
Pi-Bolt's tree already has `src/bun/version-fast-path.ts`, so the `pibolt-compat` patch of the first attempt is gone.

**Branding is not a patch:** since 2026-12-11 the fork keeps upstream's `piConfig` (`.pi`, no name).
`scripts/build-bin.sh` writes each agent's `piConfig.name`, `piConfig.configDir` and `bin` into its output
`package.json` (`apps/agents/dist/<name>/package.json`), which Pi reads at startup, in both runtimes. The agents are defined
in `apps/agents/agent.config.ts`.

**Not patched, on purpose:** `~/.agents/skills/` (the Agent Skills standard location, shared with other tools) stays
where upstream reads it; project-local `<cwd>/<configDir>/` is unchanged. `src/gen-plugin-manifest.mjs`
(`defaultAgentDir`, used by Pi-Bolt's build scripts when no agent dir is passed) still assumes `~/.pi/agent`.

## brand-config

**Status:** Removed 2026-12-11, by a revert commit that keeps the `Fork-Patch: brand-config` trailer (the original commit
stays in the history). Branding now goes on each agent's build output (see above): one fork serves several agents, and
the first experiment showed `APP_NAME` / `CONFIG_DIR_NAME` are read from the output `package.json` at startup, not frozen
into Pi-Bolt's prebuilt heap. The history below is kept for reference; `git -C vendor/pi diff bolt-v1.4.1 brand --
'**/package.json'` is empty.

**Title:** Apply brand.config.json to the coding-agent package
**Added:** 2026-12-11

**Why:** The product name and config directory come from `piConfig` and `bin`. `scripts/apply-brand.sh` writes them from
`brand.config.json`; the package name stays `@earendil-works/pi-coding-agent` (Pi-Bolt and Pi's packages use it).

**Files:** `packages/coding-agent/package.json`

**Commits** (informational; SHAs change on every sync): `2e9d07668`, reverted by `369905718`

**Expected conflicts on rebase:** none (the commit and its revert cancel out).

**Verify:** `git -C vendor/pi diff bolt-v1.4.1 brand -- '**/package.json'` prints nothing

## xdg-dirs

**Title:** XDG base directories for config, data, state and cache
**Added:** 2026-12-11

**Why:** Replace `~/.pi/agent` with XDG directories (`$XDG_CONFIG_HOME/<name>`, `$XDG_DATA_HOME/<name>`,
`$XDG_STATE_HOME/<name>`, `$XDG_CACHE_HOME/<name>`), falling back to `~/<configDir>` (cache: `~/<configDir>/cache`).
`<NAME>_CODING_AGENT_DIR` / `--agent-dir` still holds everything. Adds and exports `getConfigDir()`, `getDataDir()`,
`getStateDir()`, `getCacheDir()` (and `APP_NAME`) for extensions; `getAgentDir()` is an alias of `getConfigDir()`.
`getUserDirFor(agentDir, category)` keeps code handed an explicit agentDir (SDK, tests) in that directory.
Mapping: data = sessions, tools, bin, installed npm/git packages; state = debug log, crashes.json, TUI crash log,
mcp.log, trust.json, remote-control/; cache = models-store.json, tmp/extensions, jiti transform cache. The config and
state directories are created with mode 0700. Help text and the config screen print the resolved paths.

**Files:** `packages/coding-agent/src/`: `config.ts`, `index.ts`, `cli/args.ts`, `cli/auth-command.ts`,
`core/crash-log.ts`, `core/extensions/loader.ts`, `core/models-store.ts`, `core/package-manager.ts`,
`core/session-manager.ts`, `core/settings-manager.ts`, `core/trust-manager.ts`, `extensions/mcp/cli.ts`,
`extensions/mcp/index.ts`, `migrations.ts`, `modes/interactive/components/config-selector.ts`,
`modes/interactive/interactive-mode.ts`, `package-manager-cli.ts`, `remote-control/{service-control,service-files,service-log,store}.ts`

**Commits** (informational; SHAs change on every sync): `633d1b850`, `7da2f8b01`, `affe1dbeb`, `6f8c7f5e2`

**Expected conflicts on rebase:** the "User Config Paths" block of `config.ts`; import lines of every file above (Pi-Bolt
reorders them often); the lock and mkdir code in `settings-manager.ts`; help text in `cli/args.ts` and
`extensions/mcp/cli.ts`. New upstream code that joins paths onto `getAgentDir()` or an `agentDir` parameter needs
classifying: `grep -rnE 'join\((this\.|options\.)?agentDir|getAgentDir\(\)' packages/coding-agent/src`.

**Verify:** `scripts/verify-bin.sh` (the XDG matrix and permissions)

## brand-names

**Title:** Keep the piConfig name in Pi-Bolt builds
**Added:** 2026-12-11

**Why:** In a Pi-Bolt build, `COMMAND_NAME`, `PRODUCT_NAME` and `APP_TITLE` were always `pi-bolt` / `Pi-Bolt`. With
`piConfig.name` set, they use it, so the binary names itself in help, messages and the window title.

**Files:** `packages/coding-agent/src/config.ts`

**Commits** (informational; SHAs change on every sync): `df59f440a`

**Expected conflicts on rebase:** the `COMMAND_NAME` / `PRODUCT_NAME` / `APP_TITLE` lines of `config.ts`.

**Verify:** `apps/agents/dist/<name>/<name> --help | head -1` starts with `<name> -` (`scripts/verify-bin.sh`)

## bundled-defaults

**Title:** Read the distribution's bundled settings defaults
**Added:** 2026-12-11

**Why:** Each agent ships default Pi settings (`settings` in `apps/agents/agent.config.ts`, written to
`apps/agents/dist/<name>/defaults/settings.json`). Pi had no layer below the user's settings, and an extension loads too
late to change startup settings. `SettingsManager.create()` now reads `<getPackageDir()>/defaults/settings.json`, if it
exists, as the lowest layer: bundled < user (`<config dir>/settings.json`) < project. Bundled values are never written
back. Settings Pi reads from the global layer only (`defaultProjectTrust`, `cacheWarming`, `packages`) ignore it. A parse
error is reported like a global settings error, with the file's path.

**Files:** `packages/coding-agent/src/core/settings-manager.ts`

**Commits** (informational; SHAs change on every sync): `67fd8f911`

**Expected conflicts on rebase:** `SettingsManager.create()`, `mergeSettings()` and the field list of `SettingsManager`.

**Verify:** `scripts/verify-bin.sh` ("bundled settings.json is a settings layer", "user settings.json overrides the bundled
one")

## project-extensions-trust

**Title:** A project extensions.json requires project trust
**Added:** 2026-12-11

**Why:** First-party extensions read `<cwd>/<configDir>/extensions.json` only in trusted projects
(`ctx.isProjectTrusted()`). A project whose only project-local file was `extensions.json` counted as having no
trust-requiring resources, so Pi trusted it without asking, and a cloned repository could configure the extensions.
Adds `extensions.json` to `TRUST_REQUIRING_PROJECT_CONFIG_RESOURCES`.

**Files:** `packages/coding-agent/src/core/trust-manager.ts`

**Commits** (informational; SHAs change on every sync): `d301a101f`

**Expected conflicts on rebase:** the `TRUST_REQUIRING_PROJECT_CONFIG_RESOURCES` list.

**Verify:** `scripts/verify-bin.sh` ("project file ignored without a trust decision")
