# AGENTS.md

## What this repo is

Several rebranded agents built from one fork of the Pi coding agent, each compiled into a native binary with Pi-Bolt
(ahead of time) or stock Bun, with extensions from `packages/` compiled in. Every agent's identity (name, config dir,
runtime, extensions, default settings) comes only from `apps/agents/agent.config.ts`. The fork (`vendor/pi`, branch
`brand`) is Pi-Bolt's Pi tree plus the patches in `docs/fork-patches.md`; it carries no branding (the build brands each
agent's output).

## Layout

```
.agents/skills/      agent skills for this repo (see Skills)
apps/agents/         @devastion/agents: the agents and their build
  agent.config.ts    the agents (defineConfig): the only place identities live
  scripts/           TypeScript helpers (cli, resolve-config, gen-plugins, gen-extensions-schema, edit-config)
  dist/<name>/       each agent's binary and assets (gitignored)
packages/config/     @devastion/config: defineConfig, resolveAgents, defineExtensionConfig (library, knows no agents)
packages/plugins/    @devastion/plugins: every extension as a dependency; plugins.ts is generated (do not edit)
packages/<name>/     one extension per package (@devastion/<name>), TypeScript source, options in src/config.ts
scripts/             repo scripts (bash or TypeScript, see Hard rules); not a workspace package
lint/                Oxlint JS plugins (paths.ts: the user-directory and extensions.json rules for packages/)
tools/               reserved for workspace packages (in pnpm-workspace.yaml; not created yet)
docs/                fork-patches.md (every change on vendor/pi brand), configuration.md (extensions.json, for users)
vendor/pi/           git submodule: the fork (devastion/pi, branch brand); change only through the fork-patch skill
vendor/pi-bolt/      git submodule: Pi-Bolt at a release tag; never edit
.stage/              build staging (gitignored)
.vite-hooks/         Git hooks installed by `vp config` (pre-commit: `vp staged`)
```

## Commands

Use `vp` for every workspace operation; never call `pnpm`, `npm` or `npx` directly.

| Task                                                  | Command                                                            |
| ----------------------------------------------------- | ------------------------------------------------------------------ |
| Set up a clone (submodules, install, fork build)      | `scripts/setup.sh` (or `vp run setup`)                             |
| Install dependencies                                  | `vp install` (CI and verification: `vp install --frozen-lockfile`) |
| Add or remove a dependency                            | `vp add [-D] <pkg> --filter <workspace>`, `vp remove ...`          |
| Run a script or task                                  | `vp run <script>`, `vp run <pkg>#<script>`, `vp run -r <script>`   |
| Run a local binary                                    | `vp exec <bin>`                                                    |
| Run a one-off binary                                  | `vp dlx <pkg>`                                                     |
| Full check (formatting, lint, types, generated files) | `vp run check`                                                     |
| Unit tests (`packages/*/tests/`, not part of `check`) | `vp test`                                                          |
| Build agents (all, or `-- --agent <name>`)            | `vp run build`                                                     |
| Verify built agents (same arguments)                  | `vp run verify`                                                    |
| Other package-manager commands                        | `vp pm <cmd>`                                                      |

Exceptions:

1. `vendor/pi` is an npm workspace outside the Vite+ workspace. Build it only through
   `scripts/build-fork.sh` (Pi-Bolt's `prepare-pi.sh`, npm inside). Never run `vp install` there.
2. `vp pm` does not forward `deploy`: `scripts/build-bin.ts` calls `pnpm deploy` for that one step.
3. Workspace dependencies (`workspace:*`): `vp add` turns them into broken `catalog:` entries (`catalogMode: prefer`).
   Write them into `package.json` and run `vp install`, as `.agents/skills/add-extension/scripts/add.ts` does.
4. TypeScript scripts run with plain `node` (native type stripping, Node ≥ 22.19, the fork's minimum): directly
   (`#!/usr/bin/env node`, executable) or as `node <file>`; not `vpx`. This overrides the Vite+ section below, which
   suggests `vpx <file>`. This needs workspace packages linked, not injected: `@devastion/config` has no peer
   dependencies for that reason.

`vite.config.ts` turns caching off for `package.json` scripts (`run.cache.scripts: false`): `build` and `verify` have side
effects, and a cache hit would replay their output instead of running them. `check:generated` has none, so it is a cached
task in `vite.config.ts` (`run.tasks`).

`pnpm-workspace.yaml` enforces the supply-chain policy (`minimumReleaseAge`, `trustPolicy`, `blockExoticSubdeps`,
`strictDepBuilds`).

Key scripts:

| Script                                                     | Does                                                                                                       |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `scripts/setup.sh [--frozen-lockfile]`                     | init missing submodules, `vp install`, build the fork; rerun after pulling                                 |
| `scripts/build-bin.ts [--agent <name>]... [--all]`         | resolve the config, deploy plugins, build fork, per agent: manifest, compile, brand, defaults              |
| `scripts/verify-bin.ts [--agent <name>]... [--all]`        | per agent: runtime, branding, settings layer, schema, XDG matrix, `/hello`, `extensions.json`, live reload |
| `node apps/agents/scripts/resolve-config.ts [--agent <n>]` | validate `agent.config.ts` and print the resolved agents as JSON                                           |
| `node apps/agents/scripts/gen-plugins.ts --all [--check]`  | regenerate (or check) `packages/plugins/plugins.ts`                                                        |
| `scripts/sync-upstream.sh <bolt-tag>`                      | rebase `brand` onto a Pi-Bolt release tag; never pushes                                                    |
| `scripts/bump-pi-version.ts <version>`                     | pin the Pi and `typebox` peer dependencies (and the `typebox` catalog) to the fork's versions              |

## Configuration

`apps/agents/agent.config.ts` (`defineConfig` from `@devastion/config`):

- `scope`: the npm scope of first-party extensions. `defaults`: `runtime`, `extensions`, `settings`, `extensionSettings`.
  `agents`: each with `name` (kebab-case, unique) and `configDir` (`.<name>`, no `/`, not `.pi`, unique, and unique
  without the dot: that is its XDG name), plus optional overrides of the defaults.
- Merging: `runtime` and `extensions` replace the defaults; `settings` and `extensionSettings` deep-merge (arrays replace).
- `runtime`: `"pi-bolt"` (Pi-Bolt AOT, `image registered: true`) or `"pi"` (stock Bun ≥ 1.4.2, `build-pi.sh --stable`).
- `extensions`: a bare name is `<scope>/<name>`; `"@scope/name"` or `"npm:<name>"` is third-party. Every one must be a
  dependency of `@devastion/plugins`. Names and option types are checked by `vp run check` (each extension's
  `src/config.ts` augments `ExtensionConfigs`) and at build time by `resolve-config.ts`, whose errors name the field.
- `settings` → `dist/<name>/defaults/settings.json`, Pi's lowest settings layer (fork patch `bundled-defaults`).
- `extensionSettings` → `dist/<name>/defaults/extensions.json`. Each build also writes `dist/<name>/extensions.schema.json`.

`extensions.json`, per extension key, lowest first: the schema defaults < the bundled file < the user file
(`<getConfigDir()>/extensions.json`) < the project file (`<cwd>/<CONFIG_DIR_NAME>/extensions.json`, trusted projects only).
Invalid layers warn and keep their last valid value; edits reload live. Users' guide: `docs/configuration.md`; extension
authors: `.agents/skills/add-extension/references/extension-config.md`.

## Hard rules

- Never hardcode an agent name, config dir or the extension scope (`scope` in `agent.config.ts`, which names
  first-party extension packages). The workspace's own packages (`@devastion/config`, `@devastion/plugins`,
  `@devastion/agents`) have fixed names and may be named directly. Scripts read the resolved config
  (`resolve-config.ts`); code uses `APP_NAME` / `CONFIG_DIR_NAME` from `@earendil-works/pi-coding-agent`. Agents are
  added or changed only in `apps/agents/agent.config.ts`.
- Scripts: bash (`set -euo pipefail`) for git and process orchestration; TypeScript for anything that reads the config
  or edits JSON. Shared TypeScript lives in `apps/agents/scripts/` (`cli.ts`: arguments, exits, child processes;
  `resolve-config.ts`: the config); scripts elsewhere import it by relative path, since only `apps/agents` can resolve
  `@devastion/config` (`cli.ts` re-exports what they need). Only `resolve-config.ts` knows the config's path.
- User directories: only the exported resolvers `getConfigDir()`, `getDataDir()`, `getStateDir()`, `getCacheDir()`
  (`getAgentDir()` = config). Never `os.homedir()`, `HOME`, `USERPROFILE`, `XDG_*` or `~/` paths. Extensions keep files in
  `<category>/extensions/<name>/`. Enforced in `packages/**` by Oxlint (`paths/no-home-dir`, `lint/paths.ts`).
- Extensions read their options only with `defineExtensionConfig` (`@devastion/config/extension`); never read
  `extensions.json` directly (Oxlint `paths/no-extensions-json`). Every option in `src/config.ts` has a `default` and a
  `description`, and `src/config.ts` imports nothing from Pi.
- Generated files are never edited: `packages/plugins/plugins.ts` (`vp run check` fails when it is stale) and everything
  under `apps/agents/dist/` and `.stage/`.
- Import Pi only by its original package names (`@earendil-works/pi-*`). Never rename the fork's packages or alias
  them to the brand scope.
- Extensions ship TypeScript source (`exports` → `./src/index.ts`, `./config` → `./src/config.ts`), with
  `@earendil-works/pi-coding-agent` and `typebox` as exact peer dependencies matching the fork and a
  `link:../../vendor/pi/packages/coding-agent` dev dependency for types. Never list `@earendil-works/pi-*` or `typebox`
  in `dependencies`.
- Type checks need the fork's `dist/*.d.ts`: run `scripts/setup.sh` before `vp run check` in a fresh clone.
- The build never writes to `vendor/pi`, and the fork carries no branding (`scripts/build-bin.ts` checks its status).
- Every change to `vendor/pi` is a separate commit on `brand` with a `Fork-Patch: <id>` trailer and an entry in
  `docs/fork-patches.md` (fork-patch skill).
- Run the binary in tests with a clean environment (`env -i`, or an explicit `env` when spawning): a running pi session exports `PI_*` variables
  (`PI_PACKAGE_DIR`, `PI_CODING_AGENT_DIR`) that change what it loads and where it writes.
- Do not push, fork or publish without the user's approval.

## Verification

A change is done when:

- `vp run check` passes.
- For changes to `packages/config/`: `vp test` passes.
- For anything touching the build, extensions, `apps/agents/` or `vendor/`: `.agents/skills/build-and-verify/scripts/run.sh` passes.
- For fork changes: `.agents/skills/fork-patch/scripts/check.sh` passes.

## Skills

- `add-extension`: adding a command, tool or event handler as a compiled-in extension (with its `extensions.json` options).
- `build-and-verify`: after any change to the build, extensions, `apps/agents/agent.config.ts` or `vendor/`.
- `sync-upstream`: moving to a newer Pi / Pi-Bolt release.
- `fork-patch`: changing `vendor/pi` for what an extension cannot do.

## Agent skills

### Issue tracker

Local markdown files under `.temp/<feature>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default triage roles, each label the same as its role name. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

<!--VITE PLUS START-->

# Using Vite+, the Unified Toolchain for the Web

This project is using Vite+, a unified toolchain built on top of Vite, Rolldown, Vitest, tsdown, Oxlint, Oxfmt, and Vite Task. Vite+ wraps runtime management, package management, and frontend tooling in a single global CLI called `vp`. Vite+ is distinct from Vite, and it invokes Vite through `vp dev` and `vp build`. Run `vp help` to print a list of commands and `vp <command> --help` for information about a specific command.

Docs are local at `node_modules/vite-plus/docs` or online at https://viteplus.dev/guide/.

## Built-in Commands vs Scripts

`vp <name>` runs a built-in command. `vp run <name>` runs a `package.json` script or a `vite.config.ts` task. Scripts cannot overwrite built-ins, so `vp dev` and `vp run dev` may do different things. Check `package.json` and `vite.config.ts` first, and run `vp run <name>` when the project defines a script or task with that name.

## Running Scripts

Run TypeScript and JavaScript files with `vpx <file>`, for example `vpx ./scripts/seed.ts --dry-run`. It handles enums, decorators, JSX, and tsconfig `paths`, so do not add `tsx` or `ts-node` to run scripts. `vpx --watch <file>` reruns the file when a file it uses changes, in place of `tsx watch`. `vp node <file>` runs plain Node.js.

## Tool Versions

Run `vp toolchain` to show versions and relationships in the active Vite+
release. Add a tool name to select part of the graph. For example, run
`vp toolchain vite`. Use `--global` to ignore the local `vite-plus` package. Use
`vp why <package>` to show the package-manager dependency graph.

## Review Checklist

- [ ] Run `vp install` after pulling remote changes and before getting started.
- [ ] Run `vp check` and `vp test` to format, lint, type check and test changes.
- [ ] Check if there are `vite.config.ts` tasks or `package.json` scripts necessary for validation, run via `vp run <script>`.
- [ ] If setup, runtime, or package-manager behavior looks wrong, run `vp env doctor` and include its output when asking for help.

<!--VITE PLUS END-->
