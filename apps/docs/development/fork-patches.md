# Fork patches

Changes to the installed Pi that an extension cannot make, and to compiled-in third-party extensions (see
[Third-party extensions](#third-party-extensions)). pnpm applies them at install time (`patchedDependencies` in
`pnpm-workspace.yaml`): one patch file per package and release, on its published files (Pi: `dist/`, `.js` and `.d.ts`). Pi's
`dist/bundle/` is a second copy of Pi that stays unpatched; `scripts/build-bin.ts` fails if anything compiles it in.
Change a patch with the fork-patch skill (`.agents/skills/fork-patch/SKILL.md`); move to a newer Pi with the
sync-upstream skill.

Each patch has a stable id, one section below. A patch file holds every id for its package; the files, functions and
lines a section names are the changes that belong to it (one hunk can hold lines of two ids).

**Not patched, on purpose:** branding. `scripts/build-bin.ts` writes each agent's `piConfig.name`, `piConfig.configDir`
and `bin` into its output `package.json`, which Pi reads at startup. `~/.agents/skills/` (the Agent Skills standard
location, shared with other tools) and project-local `<cwd>/<configDir>/` stay where upstream reads them.

## xdg-dirs

**Patch:** `@earendil-works__pi-coding-agent@<version>.patch`

**Why:** Replace `~/.pi/agent` with XDG base directories (`$XDG_CONFIG_HOME/<xdgName>`, `$XDG_DATA_HOME/<xdgName>`,
`$XDG_STATE_HOME/<xdgName>`, `$XDG_CACHE_HOME/<xdgName>`, where `<xdgName>` is the agent's `configDir` without its leading
dot, `CONFIG_DIR_NAME` in `getXdgDir()`), falling back to `~/<configDir>` (cache: `~/<configDir>/cache`).
`<NAME>_CODING_AGENT_DIR` / `--agent-dir` still holds everything. Adds and exports `getConfigDir()`, `getDataDir()`,
`getStateDir()`, `getCacheDir()` (and `APP_NAME`) for extensions; `getAgentDir()` is an alias of `getConfigDir()`.
`getUserDirFor(agentDir, category)` keeps code handed an explicit agentDir (SDK, tests) in that directory. Mapping:
data = sessions, tools, bin, installed npm/git packages; state = debug log, crashes.json, TUI log, mcp.log, trust.json;
cache = models-store.json, tmp/extensions. The config and state directories are created with mode 0700. Help text and
the config screen print the resolved paths.

**Files:** under `dist/`, `config.js` and `config.d.ts` (the "User Directories" block), `index.js` and `index.d.ts`
(exports), `cli/args.js`, `cli/auth-command.js`, `cli/startup-ui.js`, `core/crash-log.js` (the 0700 `mkdirSync` in
`writeCrashLog()`), `core/models-store.js`,
`core/package-manager.js`, `core/session-manager.js`, `core/settings-manager.js` (the 0700 `mkdirSync`),
`core/trust-manager.js` (path and `mkdirSync`), `extensions/mcp/cli.js`, `extensions/mcp/index.js`, `migrations.js`,
`modes/interactive/components/config-selector.js`, `modes/interactive/interactive-mode.js` (paths, and the 0700
`mkdirSync` of the debug log), `package-manager-cli.js`.

**On sync:** new upstream code that joins paths onto `getAgentDir()` or an `agentDir` parameter needs classifying:
`grep -rnE 'join\((this\.|options\.)?agentDir|getAgentDir\(\)' dist --include='*.js' --exclude-dir=bundle`.

**Verify:** manual, no automated check: run the agent with and without `XDG_*` variables and confirm the directories
`--help` prints, the config dir mode 0700 and `auth.json` mode 0600.

## bundled-defaults

**Patch:** `@earendil-works__pi-coding-agent@<version>.patch`

**Why:** Each agent ships default Pi settings (`settings` in `apps/agents/agent.config.ts`, written to
`apps/agents/dist/<name>/defaults/settings.json`). Pi has no layer below the user's settings, and an extension loads too
late to change startup settings. `SettingsManager.create()` reads `<getPackageDir()>/defaults/settings.json`, if it
exists, as the lowest layer: bundled < user (`<config dir>/settings.json`) < project. Bundled values are never written
back. Settings Pi reads from the global layer only (`defaultProjectTrust`, `cacheWarming`, `packages`) ignore it. A
parse error is reported like a global settings error, with the file's path.

**Files:** `dist/core/settings-manager.js` (`create()`, `loadBundledSettings()`, `mergeSettings()`, the
`bundledSettings` field, every merge of global and project settings) and `dist/core/settings-manager.d.ts`.

**Verify:** `scripts/verify-bin.ts` ("bundled settings.json is a settings layer", "user settings.json overrides the
bundled one").

## bundled-keybindings

**Patch:** `@earendil-works__pi-coding-agent@<version>.patch`

**Why:** Each agent ships default keybindings (`keybindings` in `apps/agents/agent.config.ts`, written to
`apps/agents/dist/<name>/defaults/keybindings.json`). Pi reads only `<config dir>/keybindings.json`, and an extension
cannot change the keybindings Pi's own components read. `KeybindingsManager.create()` reads
`<getPackageDir()>/defaults/keybindings.json`, if it exists, below the user's file: an action the user's file sets
replaces the bundled keys for that action. `reload()` keeps the bundled layer and its load error. A parse error in the
bundled file is reported like one in the user's file, with the file's path, unless the user's file has its own.

**Files:** `dist/core/keybindings.js` (`create()`, `reload()`, the constructor and the `bundledBindings` field) and
`dist/core/keybindings.d.ts`.

**Verify:** `scripts/verify-bin.ts` ("bundled keybindings.json is a keybindings layer", "user keybindings.json
overrides the bundled one"); both need tmux and are skipped without it).

## project-extensions-trust

**Patch:** `@earendil-works__pi-coding-agent@<version>.patch`

**Why:** First-party extensions read `<cwd>/<configDir>/extensions.json` only in trusted projects
(`ctx.isProjectTrusted()`). A project whose only project-local file was `extensions.json` counted as having no
trust-requiring resources, so Pi trusted it without asking, and a cloned repository could configure the extensions.
Adds `extensions.json` to `TRUST_REQUIRING_PROJECT_CONFIG_RESOURCES`.

**Files:** `dist/core/trust-manager.js` (the `TRUST_REQUIRING_PROJECT_CONFIG_RESOURCES` list).

**Verify:** manual, no automated check: in a project whose only project-local file is `<configDir>/extensions.json`, the
agent asks for trust.

### Third-party extensions

Compiled-in third-party extensions that hardcode Pi's `~/.pi` directories would share files with stock Pi and break the
agent's branding. The `*-dirs` patches route their paths through Pi's resolvers, into `<category>/extensions/<name>/` like
the first-party extensions. Make them with `vp pm patch <package>@<version>` and `vp pm patch-commit`; on a package upgrade,
carry the patch to the new version.

## pi-web-access-dirs

**Patch:** `pi-web-access@<version>.patch`

**Why:** `getWebSearchConfigDir()` read `web-search.json` from `PI_CODING_AGENT_DIR`, `$XDG_CONFIG_HOME/pi`, `~/.pi/agent`
or `~/.pi`, so an agent read stock Pi's search configuration and API keys. Now: config
`<getConfigDir()>/extensions/pi-web-access/web-search.json`, fetch cache
`<getCacheDir()>/extensions/pi-web-access/web-search-cache` (`PI_WEB_ACCESS_CACHE_ROOT` still overrides), upgrade notice
state `<getStateDir()>/extensions/pi-web-access`. `dist/mcp-cli.js` (the standalone `pi-web-access-mcp` bin) is not
compiled in and stays unpatched.

**Files:** `dist/index.js` (`getWebSearchConfigDir()`, `getFetchCacheDir()`, `showUpgradeNotice()`)

**Verify:** manual, no automated check: run the agent with every `XDG_*` variable set and confirm it writes no
files outside the resolved directories.

## pi-fff-dirs

**Patch:** `@ff-labs__pi-fff@<version>.patch`

**Why:** `piDataDir()` fell back to `~/.pi/agent` (the agent does not set `PI_CODING_AGENT_DIR`), so the frecency and
history databases were created there and `pi-fff.json` was read from there. Now: config
`<getConfigDir()>/extensions/pi-fff/pi-fff.json`, databases `<getDataDir()>/extensions/pi-fff/{frecency,history}`. Reusing
an existing fff.nvim database (upstream behaviour) is unchanged.

**Files:** `src/paths.ts` (`resolveDbPaths()`, `piDataDir()`)

**Verify:** manual, no automated check: run the agent with every `XDG_*` variable set and confirm it writes no
files outside the resolved directories.

## pi-fff-override

**Patch:** `@ff-labs__pi-fff@<version>.patch`

**Why:** In its default mode (`tools-and-ui`) pi-fff adds `ffgrep` and `fffind` next to Pi's `grep` and `find`, so every
request carries two search tool sets and their guidelines, and the model kept using Pi's tools. The default mode becomes
`override`: pi-fff registers its tools as `grep`, `find` (and `multi_grep`), replacing Pi's, and keeps its @-mention
autocomplete. pi-fff reads its mode only from its `--fff-mode` flag, `PI_FFF_MODE` or `pi-fff.json`, none of which the
agent config can ship, hence the patch. Those three still override the default.

**Files:** `src/index.ts` (the `currentMode` initial value and the `fff-mode` fallback in `resolveStartupConfig()`)

**On sync:** check that the mode names and the `override` tool names (`grep`, `find`, `multi_grep`) are unchanged; the
safety gate's `pathTools` default names them.

**Verify:** manual, no automated check: in a new session, `/fff-mode` reports `override` and the tool list has `grep` and
`find` but no `ffgrep` or `fffind`.

## context-mode-dirs

**Patch:** `context-mode@<version>.patch`

**Why:** context-mode kept its databases in `~/.context-mode` (`dataRootOf()`, and `scanAll()` for v1 leftovers), read
stock Pi's settings from `PI_CODING_AGENT_DIR` or `~/.pi/agent` (`piAgentDirOf()`), and a project's from `.pi/`
(`PROJECT_DIR`). Now: data `<getDataDir()>/extensions/context-mode` (`CONTEXT_MODE_DATA_DIR` still overrides), settings
from `getConfigDir()` and the project's `CONFIG_DIR_NAME`. A new `pi/index.d.ts` types the extension entry for the type
checks. The package's exports map does not list `./pi/index.js`, so `apps/agents/scripts/gen-plugins.ts` imports it by
file path (`./node_modules/context-mode/pi/index.js`) instead of through the package name.

Not carried over: the package's skills (`ctx-stats`, `ctx-doctor`, `ctx-upgrade`) are not bundled; the `ctx_stats` and
`ctx_doctor` tools stay. The `ctx_upgrade` tool cannot upgrade a compiled-in extension: move the catalog pin instead.

**Files:** `pi/index.js` (`dataRootOf()`, `scanAll()`, `piAgentDirOf()`, `PROJECT_DIR`), `pi/index.d.ts`
(new: the extension's type, for the type checks)

**Verify:** manual, no automated check: run the agent with every `XDG_*` variable set and confirm it writes no
files outside the resolved directories.
