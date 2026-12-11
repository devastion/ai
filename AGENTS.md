# AGENTS.md

## What this repo is

Several rebranded agents built from one fork of the Pi coding agent, each compiled into a native binary with Pi-Bolt
(ahead of time) or stock Bun, with extensions from `packages/` compiled in. Every agent's identity (name, config dir,
runtime, extensions, default settings) comes only from `apps/agents/agent.config.ts`. The fork (`vendor/pi`, the brand
branch) is Pi-Bolt's Pi tree plus the patches in `docs/fork-patches.md`; it carries no branding (the build brands each
agent's output). Terms: `GLOSSARY.md`. Decisions: `docs/adr/`.

## Layout

```
.agents/skills/      workflow skills for this repo (see Skills)
apps/agents/         @devastion/agents: the agents and their build
  agent.config.ts    the agents (defineConfig): the only place identities live
  scripts/           TypeScript helpers (cli, resolve-config, gen-plugins, gen-extensions-schema, edit-config)
  dist/<name>/       each agent's binary and assets (gitignored)
packages/config/     @devastion/config: defineConfig, resolveAgents, defineExtensionConfig (library, knows no agents)
packages/plugins/    @devastion/plugins: every extension as a dependency; plugins.ts is generated (do not edit)
packages/<name>/     one extension per package, TypeScript source, options in src/config.ts
tools/harness/       @devastion/harness: mock model and clean-env sandbox; binary end-to-end suites (test/*.e2e.ts)
tools/evals/         @devastion/evals: behavioural evals against a real model (fixtures/, evals/*.eval.ts)
scripts/             repo scripts (bash or TypeScript, see Hard rules); not a workspace package
lint/                Oxlint JS plugins (paths.ts: the user-directory and extensions.json rules for packages/)
docs/                fork-patches.md (every change on the brand branch), configuration.md (extensions.json, for users), adr/
vendor/pi/           git submodule: the fork (devastion/pi, brand branch); change only through the fork-patch skill
vendor/pi-bolt/      git submodule: Pi-Bolt at a release tag; never edit
.stage/              build staging (gitignored)
```

## Commands

Use `vp` (Vite+) for every workspace operation; never call `pnpm`, `npm` or `npx` directly. `vp help` and
`vp <command> --help` list the commands; docs are in `node_modules/vite-plus/docs`. `vp <name>` is a built-in command,
`vp run <name>` a `package.json` script or `vite.config.ts` task. When the toolchain misbehaves, include
`vp env doctor` output.

| Task                                                  | Command                                                            |
| ----------------------------------------------------- | ------------------------------------------------------------------ |
| Set up a clone (submodules, install, fork build)      | `scripts/setup.sh` (or `vp run setup`); rerun after pulling        |
| Install dependencies                                  | `vp install` (CI and verification: `vp install --frozen-lockfile`) |
| Add or remove a dependency                            | `vp add [-D] <pkg> --filter <workspace>`, `vp remove ...`          |
| Run a script or task                                  | `vp run <script>`, `vp run <pkg>#<script>`, `vp run -r <script>`   |
| Run a local binary / a one-off binary                 | `vp exec <bin>` / `vp dlx <pkg>`                                   |
| Full check (formatting, lint, types, generated files) | `vp run check` (plain `vp check` skips the generated-file check)   |
| Unit tests (`packages/*/tests/`, not part of `check`) | `vp test`                                                          |
| Binary end-to-end suites (after `vp run build`)       | `vp run @devastion/harness#test:e2e`                               |
| Evals (real model; see `tools/evals/README.md`)       | `vp run @devastion/evals#eval`                                     |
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
   (`#!/usr/bin/env node`, executable) or as `node <file>`, never through `vpx`. This needs workspace packages linked,
   not injected: `@devastion/config` has no peer dependencies for that reason.

## Change an agent

1. Edit `apps/agents/agent.config.ts`. Its fields are documented in `packages/config/src/types.ts`.
2. Run `node apps/agents/scripts/resolve-config.ts --agent <name>`: it prints the resolved agent, or an error naming the
   field.
3. Build and verify that agent (build-and-verify skill, `--agent <name>`). `runtime: "pi"` needs stock Bun ≥ 1.4.2.

Extension options: `docs/configuration.md` (users), `.agents/skills/add-extension/references/extension-config.md`
(extension authors).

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
- Options that could weaken the safety gate or run commands outside it are tighten-only: pass `mergeProject` to
  `defineExtensionConfig` so a project file can only make them stricter (`packages/safety-gate/src/merge.ts`,
  `packages/tools/src/index.ts`).
- Packages are deep modules: import one only through the files its `exports` names (`packages/README.md`; enforced by
  `vp run lint:boundaries`, part of `vp run check`).
- Extensions keep the package shape `add.ts` scaffolds (add-extension skill). Pi and `typebox` are exact peer
  dependencies: never list `@earendil-works/pi-*` or `typebox` in `dependencies`.
- Generated files are never edited: `packages/plugins/plugins.ts` (`vp run check` fails when it is stale) and everything
  under `apps/agents/dist/` and `.stage/`.
- Import Pi only by its original package names (`@earendil-works/pi-*`). Never rename the fork's packages or alias
  them to the extension scope.
- Type checks need the fork's `dist/*.d.ts`: run `scripts/setup.sh` before `vp run check` in a fresh clone.
- The build never writes to `vendor/pi`, and the fork carries no branding (`scripts/build-bin.ts` checks its status).
- Every change to `vendor/pi` is a separate commit on the brand branch with a `Fork-Patch: <id>` trailer and an entry in
  `docs/fork-patches.md` (fork-patch skill). Commit order with submodules:
  `.agents/skills/fork-patch/references/submodule-commits.md`.
- Run the binary in tests with a clean environment (`env -i`, or an explicit `env` when spawning): a running pi session
  exports `PI_*` variables (`PI_PACKAGE_DIR`, `PI_CODING_AGENT_DIR`) that change what it loads and where it writes.
- Do not push, fork or publish without the user's approval.

## Verification

A change is done when:

- `vp run check` passes.
- For changes to a package with `tests/`: `vp test` passes.
- For changes to an extension with a suite in `tools/harness/test/`: `vp run @devastion/harness#test:e2e` passes after
  `vp run build`.
- For changes under the paths the build-and-verify skill's description lists: `.agents/skills/build-and-verify/scripts/run.sh` passes.
- For fork changes: `.agents/skills/fork-patch/scripts/check.sh` passes.

## Skills

- `add-extension`: adding a command, tool or event handler as a compiled-in extension (with its `extensions.json` options).
- `build-and-verify`: after changes to the build inputs listed in its description.
- `sync-upstream`: moving to a newer Pi / Pi-Bolt release.
- `fork-patch`: changing `vendor/pi` for what an extension cannot do.

## Workflow skills

- Issue tracker: local markdown files under `.temp/<feature>/`. See `docs/agents/issue-tracker.md`.
- Domain docs: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
