# AGENTS.md

## What this repo is

Several rebranded agents built from one fork of the Pi coding agent, each compiled into a native binary with stock Bun,
with extensions from `packages/` compiled in. Every agent's identity (name, config dir, extensions, default settings)
comes only from `apps/agents/agent.config.ts`. The fork is Pi's npm packages at one pinned release
(`@earendil-works/pi-coding-agent` and `@earendil-works/pi-tui` in the `pnpm-workspace.yaml` catalog) plus the patches
in `patches/` (Pi's, and those of the compiled-in third-party extensions), which pnpm
applies at install time (`apps/docs/development/fork-patches.md`); it carries no branding (the build brands each agent's output). Terms:
`GLOSSARY.md`.

## Layout

```
.agents/skills/      workflow skills for this repo (see Skills)
apps/agents/         @devastion/agents: the agents and their build
  agent.config.ts    the agents (defineConfig): the only place identities live
  scripts/           TypeScript helpers (cli, resolve-config, gen-plugins, gen-extensions-schema, edit-config)
  dist/<name>/       each agent's binary and assets (gitignored)
apps/docs/           @devastion/docs: the VitePress docs site, home of all docs (no READMEs in packages/, patches/, tools/)
  guide/             getting started and configuration, for users
  extensions/        one page per extension; scripts/gen-pages.ts writes the options table each page includes
  integrations/      host programs (PiPilot)
  development/       setup (index), build, packages, config library, UI kit, internals,
                     fork patches (one entry per patch id), evals, skill evals
  glossary.md        includes GLOSSARY.md
packages/config/     @devastion/config: defineConfig, resolveAgents, defineExtensionConfig (library, knows no agents)
packages/plugins/    @devastion/plugins: every extension as a dependency; plugins.ts is generated (do not edit)
packages/ui/         @devastion/ui: the UI kit extensions ask the user and show state through (library, not an extension)
packages/<name>/     one extension per package, TypeScript source, options in src/config.ts
integrations/        code that runs in another host program, never compiled into an agent
  hammerspoon/       @devastion/hammerspoon-spoon: the Pi Spoon (Pi.spoon2/) and PiPilot (PiPilot.spoon2/); each module's
                     .ts compiles to a .js and .d.ts that are generated and committed (scripts/build.ts)
tools/harness/       @devastion/harness: mock model and clean-env sandbox; binary end-to-end suites (test/*.e2e.ts);
                     scripts/mock.ts: run a built agent by hand against the mock model
tools/git/           @devastion/git: git library (no Pi imports): runner, parsers, cache, Task worktrees, merge, rebase, landing
tools/evals/         @devastion/evals: behavioural evals against a real model (fixtures/, evals/*.eval.ts, history/);
                     each skill's own cases live in skills/<name>/evals/ (evals.json, triggers.json),
                     each prompt template's in prompts/evals/<template>.json;
                     skill-creator/: TypeScript port of Anthropic's skill-creator evaluation (run-benchmark,
                     run-eval, run-loop, the review page); its agents/, references/, assets/, viewer.html are verbatim
scripts/             repo scripts (bash or TypeScript, see Hard rules); not a workspace package
skills/ prompts/     Bundled resources: copied beside every agent's binary, loaded by agents that list resources
                     (apps/docs/extensions/resources.md);
                     vp run check:resources validates skills/ and prompts/
lint/                custom lint rules (paths.ts: Oxlint plugin for packages/ user directories and extensions.json;
                     ui.ts: Oxlint plugin, packages/ ask the user only through the UI kit;
                     boundaries.ts: dependency-cruiser package boundaries)
patches/             the fork patches: Pi's and the third-party extensions' (pnpm patchedDependencies); fork-patch skill
.github/workflows/   CI, both run by hand: check.yml (check and unit tests), docs.yml (docs deploy, from main)
.stage/              build staging (gitignored)
CODING_STANDARDS.md  judgement calls for review; the reviewer subagent and the review skill apply it
```

## Commands

Use `vp` (Vite+) for every workspace operation; never call `pnpm`, `npm` or `npx` directly. `vp help` and
`vp <command> --help` list the commands; docs are in `node_modules/vite-plus/docs`. `vp <name>` is a built-in command,
`vp run <name>` a `package.json` script or `vite.config.ts` task. When the toolchain misbehaves, include
`vp env doctor` output.

| Task                                                                         | Command                                                            |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Set up a clone (install, which applies the patches)                          | `scripts/setup.sh` (or `vp run setup`); rerun after pulling        |
| Install dependencies                                                         | `vp install` (CI and verification: `vp install --frozen-lockfile`) |
| Add or remove a dependency                                                   | `vp add [-D] <pkg> --filter <workspace>`, `vp remove ...`          |
| Run a script or task                                                         | `vp run <script>`, `vp run <pkg>#<script>`, `vp run -r <script>`   |
| Run a local binary / a one-off binary                                        | `vp exec <bin>` / `vp dlx <pkg>`                                   |
| Full check (format, lint, types, then every repository check, knip included) | `vp run check` (plain `vp check` runs only the first three)        |
| Check, then build every agent                                                | `vp run ready`                                                     |
| Unused files, exports and dependencies (knip, part of `check`)               | `vp run lint:unused`                                               |
| Format and fix only your files                                               | `vp check --fix <paths>` (bare `--fix` rewrites every file)        |
| Unit tests (`packages/*/tests/`, not part of `check`)                        | `vp test`                                                          |
| Binary end-to-end suites (after `vp run build`)                              | `vp run @devastion/harness#test:e2e [<file filter>]` (no `--`)     |
| Run a built agent by hand, against the mock model                            | `node tools/harness/scripts/mock.ts` (prints the command)          |
| Evals (real model; see `apps/docs/development/evals.md`)                     | `vp run @devastion/evals#eval`                                     |
| Skill benchmark (real model; same page)                                      | `vp run @devastion/evals#run-benchmark --skill <name>`             |
| Build agents (all, or `-- --agent <name>`)                                   | `vp run build`                                                     |
| Verify built agents (same arguments)                                         | `vp run verify`                                                    |
| Other package-manager commands                                               | `vp pm <cmd>`                                                      |

Exceptions:

1. `vp pm` does not forward `deploy`: `scripts/build-bin.ts` calls `pnpm deploy` for that one step.
2. Workspace dependencies (`workspace:*`): `vp add` turns them into broken `catalog:` entries (`catalogMode: prefer`).
   Write them into `package.json` and run `vp install`, as `.agents/skills/add-extension/scripts/add.ts` does.
3. TypeScript scripts run with plain `node` (native type stripping, Node ≥ 22.19, the fork's minimum): directly
   (`#!/usr/bin/env node`, executable) or as `node <file>`, never through `vpx`. This needs workspace packages linked,
   not injected: `@devastion/config` has no peer dependencies for that reason.

## Change an agent

1. Edit `apps/agents/agent.config.ts`. Its fields are declared in `packages/config/src/types.ts` and validated by
   `resolveAgents` (`packages/config/src/resolve.ts`); rules: `apps/docs/development/index.md` (Agent config).
2. Run `node apps/agents/scripts/resolve-config.ts --agent <name>`: it prints the resolved agent, or an error naming the
   field.
3. Build and verify that agent (build-and-verify skill, `--agent <name>`). The build needs stock Bun ≥ 1.4.2.

Extension options: `.agents/skills/add-extension/references/extension-config.md`.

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
- Packages are deep modules: import one only through the files its `exports` names (`apps/docs/development/packages.md`; enforced by
  `vp run lint:boundaries`, part of `vp run check`).
- Extensions keep the package shape `add.ts` scaffolds (add-extension skill). Pi and `typebox` are exact peer
  dependencies: never list `@earendil-works/pi-*` or `typebox` in `dependencies`.
- Generated files are never edited: `packages/plugins/plugins.ts` (`vp run check` fails when it is stale) and everything
  under `apps/agents/dist/` and `.stage/`. Each Spoon module's `.js` and `.d.ts` come from its `.ts`
  (`node integrations/hammerspoon/scripts/build.ts`; `vp run check` fails when they are stale), and
  `integrations/hammerspoon/types/hammerspoon.d.ts` is copied from the installed app (`node integrations/hammerspoon/scripts/update-types.ts`).
- Import Pi only by its original package names (`@earendil-works/pi-*`). Never rename the fork's packages or alias
  them to the extension scope.
- Type checks read the patched `.d.ts` of the installed Pi: run `scripts/setup.sh` before `vp run check` in a fresh clone.
- The build compiles Pi's patched `dist/`, never its unpatched `dist/bundle/` (`scripts/build-bin.ts` checks), and the
  fork carries no branding.
- Change Pi (and a compiled-in third-party extension) only through its patch file, with `vp pm patch` / `vp pm patch-commit`, and an entry per patch id in
  `apps/docs/development/fork-patches.md` (fork-patch skill). Never edit the patch file by hand.
- Run the binary in tests with a clean environment (`env -i`, or an explicit `env` when spawning): a running pi session
  exports `PI_*` variables (`PI_PACKAGE_DIR`, `PI_CODING_AGENT_DIR`) that change what it loads and where it writes.
  Point manual runs at the mock model (`tools/harness/scripts/mock.ts`): `PI_OFFLINE` does not stop model requests, and
  a real provider receives the prompt.
- Code has no comments, except directives (lint and type-check suppressions, `@ts-*`, shebangs, `/// <reference`,
  and `# v<release>` tags after pinned action SHAs). Names and small functions carry the meaning. When something is
  complex, explain it in `apps/docs/` (the page that owns that area) and leave the code bare. Markdown, fixtures and
  generated output are out of this rule. Generated files get no header.
- Do not push, fork or publish without the user's approval.

## Verification

A change is done when:

- `vp run check` passes.
- For changes to a package with `tests/`: `vp test` passes.
- For changes to an extension with a suite in `tools/harness/test/`: `vp run @devastion/harness#test:e2e` passes after
  `vp run build`.
- For changes under the paths the build-and-verify skill's description lists: `.agents/skills/build-and-verify/scripts/run.sh` passes.
- For fork changes: `.agents/skills/fork-patch/scripts/check.sh` passes.
- For changes to an extension's behaviour: a `docs-verifier` subagent finds no mismatch between its
  `apps/docs/extensions/<name>.md` page and its source.
- For changes to a bundled skill or prompt template, or their `evals/`: `vp run check:evals` passes (part of `vp run check`). Offer the user
  the skill evals (`apps/docs/development/evals.md`); they cost money, so the user runs them.

## Worktrees

- Each agent session works in its own **Session worktree**, so sessions never share files, staging or check failures: before
  the first edit, `git worktree add .worktrees/<feature> -b <feature>`, then `scripts/setup.sh --frozen-lockfile`
  inside it. The main checkout belongs to the user.
- Finish a worktree only when the user asks (that request is the approval for these steps): rebase its branch onto the
  default branch, fast-forward the main checkout's default branch to it (`git merge --ff-only <feature>` there, never a
  merge commit), then `git worktree remove .worktrees/<feature>` and `git branch -d <feature>`.
- Paths outside the repo that load from the main checkout (the Hammerspoon `init.js` loads `Pi.spoon2` from it) see a
  worktree's changes only after its branch is merged.

## Commits

- Commit only when the user explicitly approves that commit. Approval covers one commit; amending, rebasing or any
  other history rewrite needs its own approval. Without approval, leave the changes uncommitted and offer a message.
- Commit after the Verification checks pass, staging only the files the change touched.
- Subject: imperative, sentence case, no type prefix or trailing period, at most 72 characters
  (`Remove the agent runtime option`).
- Body: a blank line, then `- ` bullets wrapped at 72 columns, one per change, naming the file or area and why.

## Skills

- `primitive-check`: before adding or changing agent behaviour, check what Pi and this repo already provide.
- `add-extension`: adding a command, tool or event handler as a compiled-in extension (with its `extensions.json` options).
- `build-and-verify`: after changes to the build inputs listed in its description.
- `sync-upstream`: moving to a newer Pi release (any `@earendil-works/pi-*` upgrade; not the generic bundled `upgrade` skill).
- `fork-patch`: changing the installed Pi for what an extension cannot do.
- `hammerspoon2-spoons`: changing or reviewing the Pi Spoon and PiPilot (`integrations/hammerspoon/`).

## Workflow skills

- Issue tracker: local markdown files under `.temp/<feature>/`.
- Domain docs: `GLOSSARY.md` at the repo root.
