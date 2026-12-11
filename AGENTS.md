# AGENTS.md

## What this repo is

A rebranded fork of the Pi coding agent, compiled into a native binary with Pi-Bolt's ahead-of-time toolchain, with
extensions from `packages/` compiled in. The product name, config directory and npm scope come only from
`brand.config.json`. The fork (`vendor/pi`, branch `brand`) is Pi-Bolt's Pi tree plus the patches in
`docs/fork-patches.md`.

## Layout

```
.agents/skills/   agent skills for this repo (see Skills)
apps/cli/         @devastion/cli: build orchestration only; dist/ holds the binary and its assets (gitignored)
packages/plugins/ @devastion/plugins: compile-in manifest (plugins.ts, with @extensions markers)
packages/<name>/  one extension per package (@devastion/<name>), TypeScript source
scripts/          repo shell scripts (bash); not a workspace package
tools/            reserved for workspace packages
docs/             fork-patches.md: every change on vendor/pi brand
vendor/pi/        git submodule: the fork (devastion/pi, branch brand); change only through the fork-patch skill
vendor/pi-bolt/   git submodule: Pi-Bolt at a release tag; never edit
.stage/           build staging (gitignored)
```

## Commands

Use `vp` for every workspace operation; never call `pnpm`, `npm` or `npx` directly.

| Task                                        | Command                                                            |
| ------------------------------------------- | ------------------------------------------------------------------ |
| Install dependencies                        | `vp install` (CI and verification: `vp install --frozen-lockfile`) |
| Add or remove a dependency                  | `vp add [-D] <pkg> --filter <workspace>`, `vp remove ...`          |
| Run a script or task                        | `vp run <script>`, `vp run <pkg>#<script>`, `vp run -r <script>`   |
| Run a local binary                          | `vp exec <bin>`                                                    |
| Run a one-off binary                        | `vp dlx <pkg>`                                                     |
| Full check (format, lint, types, path rule) | `vp run check`                                                     |
| Other package-manager commands              | `vp pm <cmd>`                                                      |

Exceptions:

1. `vendor/pi` is an npm workspace outside the Vite+ workspace. Build it only through
   `PIBOLT_PI=<abs vendor/pi> vendor/pi-bolt/scripts/prepare-pi.sh` (npm inside). Never run `vp install` there.
2. `vp pm` does not forward `deploy`: `scripts/build-bin.sh` calls `pnpm deploy` for that one step.
3. Workspace dependencies (`workspace:*`): `vp add` turns them into broken `catalog:` entries (`catalogMode: prefer`).
   Write them into `package.json` and run `vp install`, as `.agents/skills/add-extension/scripts/add.sh` does.

Key scripts:

| Script                                 | Does                                                                               |
| -------------------------------------- | ---------------------------------------------------------------------------------- |
| `vp run @devastion/cli#build:bin`      | `scripts/build-bin.sh`: deploy plugins, build fork, fetch runtime, compile, rename |
| `scripts/verify-bin.sh [dist]`         | binary checks: AOT image, branding, XDG matrix, `/hello`, permissions              |
| `scripts/apply-brand.sh [--check]`     | write (or check) `brand.config.json` into the fork's coding-agent `package.json`   |
| `scripts/sync-upstream.sh <bolt-tag>`  | rebase `brand` onto a Pi-Bolt release tag; never pushes                            |
| `scripts/bump-pi-version.sh <version>` | pin the extensions' `@earendil-works/pi-coding-agent` peer dependency              |

## Hard rules

- Never hardcode the product name or config dir. Scripts read `brand.config.json`; code uses `APP_NAME` /
  `CONFIG_DIR_NAME` from `@earendil-works/pi-coding-agent`.
- User directories: only the exported resolvers `getConfigDir()`, `getDataDir()`, `getStateDir()`, `getCacheDir()`
  (`getAgentDir()` = config). Never `os.homedir()`, `HOME`, `USERPROFILE`, `XDG_*` or `~/` paths. Extensions keep files in
  `<category>/extensions/<name>/`. Enforced in `packages/**` by Oxlint and `vp run lint:paths`.
- Import Pi only by its original package names (`@earendil-works/pi-*`). Never rename the fork's packages or alias
  them to the brand scope.
- Extensions ship TypeScript source (`exports` → `./src/index.ts`), with `@earendil-works/pi-coding-agent` as an exact
  peer dependency matching the fork version and a `link:../../vendor/pi/packages/coding-agent` dev dependency for types.
  Never list `@earendil-works/pi-*` in `dependencies`.
- Type checks need the fork's `dist/*.d.ts`: build the fork once before `vp run check` in a fresh clone.
- Changing the brand: edit `brand.config.json`, run `scripts/apply-brand.sh`, commit the result on `brand` with
  `Fork-Patch: brand-config`.
- Every change to `vendor/pi` is a separate commit on `brand` with a `Fork-Patch: <id>` trailer and an entry in
  `docs/fork-patches.md` (fork-patch skill).
- Run the binary in tests with a clean environment (`env -i`): a running pi session exports `PI_*` variables
  (`PI_PACKAGE_DIR`, `PI_CODING_AGENT_DIR`) that change what it loads and where it writes.
- Do not push, fork or publish without the user's approval.

## Verification

A change is done when:

- `vp run check` passes.
- For anything touching the build, extensions, `brand.config.json` or `vendor/`: `.agents/skills/build-and-verify/scripts/run.sh` passes.
- For fork changes: `.agents/skills/fork-patch/scripts/check.sh` passes.

## Skills

- `add-extension`: adding a command, tool or event handler as a compiled-in extension.
- `build-and-verify`: after any change to the build, extensions, brand config or `vendor/`.
- `sync-upstream`: moving to a newer Pi / Pi-Bolt release.
- `fork-patch`: changing `vendor/pi` for what an extension cannot do.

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
