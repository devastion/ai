# Fork patches

Changes to the installed Pi that an extension cannot make, and to compiled-in third-party extensions (see
[Third-party extensions](#third-party-extensions)). pnpm applies them at install time (`patchedDependencies` in
`pnpm-workspace.yaml`): one patch file per package and release, on its published files (Pi: `dist/`, `.js` and `.d.ts`). Pi's
`dist/bundle/` is a second copy of Pi that stays unpatched; `scripts/build-bin.ts` fails if anything compiles it in.
Change a patch with the fork-patch skill (`.agents/skills/fork-patch/SKILL.md`); move to a newer Pi with the
sync-upstream skill.

Each patch has a stable id, one section below. A patch file holds every id for its package; the files and functions a
section names are the hunks that belong to it.

**Not patched, on purpose:** branding. `scripts/build-bin.ts` writes each agent's `piConfig.name`, `piConfig.configDir`
and `bin` into its output `package.json`, which Pi reads at startup. `~/.agents/skills/` (the Agent Skills standard
location, shared with other tools) and project-local `<cwd>/<configDir>/` stay where upstream reads them.

## xdg-dirs

**Patch:** `@earendil-works__pi-coding-agent@<version>.patch`

**Why:** Replace `~/.pi/agent` with XDG base directories (`$XDG_CONFIG_HOME/<name>`, `$XDG_DATA_HOME/<name>`,
`$XDG_STATE_HOME/<name>`, `$XDG_CACHE_HOME/<name>`), falling back to `~/<configDir>` (cache: `~/<configDir>/cache`).
`<NAME>_CODING_AGENT_DIR` / `--agent-dir` still holds everything. Adds and exports `getConfigDir()`, `getDataDir()`,
`getStateDir()`, `getCacheDir()` (and `APP_NAME`) for extensions; `getAgentDir()` is an alias of `getConfigDir()`.
`getUserDirFor(agentDir, category)` keeps code handed an explicit agentDir (SDK, tests) in that directory. Mapping:
data = sessions, tools, bin, installed npm/git packages; state = debug log, crashes.json, TUI log, mcp.log, trust.json;
cache = models-store.json, tmp/extensions. The config and state directories are created with mode 0700. Help text and
the config screen print the resolved paths.

**Files:** under `dist/`, `config.js` and `config.d.ts` (the "User Directories" block), `index.js` and `index.d.ts`
(exports), `cli/args.js`, `cli/auth-command.js`, `cli/startup-ui.js`, `core/crash-log.js`, `core/models-store.js`,
`core/package-manager.js`, `core/session-manager.js`, `core/settings-manager.js` (the 0700 `mkdirSync`),
`core/trust-manager.js` (path and `mkdirSync`), `extensions/mcp/cli.js`, `extensions/mcp/index.js`, `migrations.js`,
`modes/interactive/components/config-selector.js`, `modes/interactive/interactive-mode.js`, `package-manager-cli.js`.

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

## project-extensions-trust

**Patch:** `@earendil-works__pi-coding-agent@<version>.patch`

**Why:** First-party extensions read `<cwd>/<configDir>/extensions.json` only in trusted projects
(`ctx.isProjectTrusted()`). A project whose only project-local file was `extensions.json` counted as having no
trust-requiring resources, so Pi trusted it without asking, and a cloned repository could configure the extensions.
Adds `extensions.json` to `TRUST_REQUIRING_PROJECT_CONFIG_RESOURCES`.

**Files:** `dist/core/trust-manager.js` (the `TRUST_REQUIRING_PROJECT_CONFIG_RESOURCES` list).

**Verify:** manual, no automated check: in a project whose only project-local file is `<configDir>/extensions.json`, the
agent asks for trust.

## editor-internals

**Patch:** `@earendil-works__pi-tui@<version>.patch`

**Why:** The Vim mode extension (`packages/vim`) edits the prompt through `Editor`, which exposes the cursor only through
`getCursor()` and keeps its state and layout `private` in the type declarations. Makes `state` and `layoutText()`
`protected` so a subclass can place the cursor and paint a Visual selection with the type checker's help, not casts. Only
the `.d.ts` changes: the compiled JavaScript already behaves this way.

**Files:** `dist/components/editor.d.ts` (the `state` field and `layoutText()`).

**On sync:** check that `state` still holds `lines`, `cursorLine` and `cursorCol`, and that `layoutText()` still returns
the layout lines `render()` draws.

**Verify:** `vp run check` (the `packages/vim` type check fails without the patch).

## Third-party extensions

Compiled-in third-party extensions that hardcode Pi's `~/.pi` directories would share files with stock Pi and break the
agent's branding. These patches route their paths through Pi's resolvers, into `<category>/extensions/<name>/` like the
first-party extensions. Make them with `vp pm patch <package>@<version>` and `vp pm patch-commit`; on a package upgrade,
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

## context-mode-dirs

**Patch:** `context-mode@<version>.patch`

**Why:** context-mode kept its databases in `~/.context-mode` (`dataRootOf()`, and `scanAll()` for v1 leftovers), read
stock Pi's settings from `PI_CODING_AGENT_DIR` or `~/.pi/agent` (`piAgentDirOf()`), and a project's from `.pi/`
(`PROJECT_DIR`). Now: data `<getDataDir()>/extensions/context-mode` (`CONTEXT_MODE_DATA_DIR` still overrides), settings
from `getConfigDir()` and the project's `CONFIG_DIR_NAME`. Its exports map also gains `./pi/index.js`, so the build can
import the extension entry (`apps/agents/scripts/gen-plugins.ts` accepts an exports map only when it exports that entry),
and `pi/index.d.ts` types it.

Not carried over: the package's skills (`ctx-stats`, `ctx-doctor`, `ctx-upgrade`) are not bundled; the `ctx_stats` and
`ctx_doctor` tools stay. The `ctx_upgrade` tool cannot upgrade a compiled-in extension: move the catalog pin instead.

**Files:** `package.json` (`exports`), `pi/index.js` (`dataRootOf()`, `scanAll()`, `piAgentDirOf()`, `PROJECT_DIR`), `pi/index.d.ts`
(new: the extension's type, for the type checks)

**Verify:** manual, no automated check: run the agent with every `XDG_*` variable set and confirm it writes no
files outside the resolved directories.

## bundled-themes

**Patch:** `@earendil-works__pi-coding-agent@1.9.1.patch`

**Why:** The interactive mode applies the configured theme in `init()`, before extensions bind. Extension themes are
registered on `resources_discover`, so a bundled theme such as `tokyonight-night` is missing from the theme registry
and startup fails with "Theme not found" before falling back to the system theme. The resource loader now always loads
`<getPackageDir()>/themes` as an additional theme path, so the theme exists before the first theme is applied.

**Files:** `dist/core/resource-loader.js` (the `DefaultResourceLoader` constructor sets `additionalThemePaths`; the
`getPackageDir` import).

**Verify:** `scripts/verify-bin.ts` ("interactive startup reaches the editor with no errors"), which
`build-and-verify` runs; `.agents/skills/fork-patch/scripts/check.sh`.
