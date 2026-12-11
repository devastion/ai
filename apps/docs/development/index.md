---
sidebarTitle: Setup and build
---

# Development

Needs Node.js 22.19 or newer, Git, Bash 4.4 or newer, [Bun](https://bun.sh) 1.4.2 or newer and
[Vite+](https://viteplus.dev/guide/) (`vp`).

- Set up a fresh clone (dependencies, Pi from npm with the fork patches), and again after pulling:

```bash
scripts/setup.sh
```

`--frozen-lockfile` installs without touching the lockfile (CI, verification, a new worktree).

- Check, then build every agent:

```bash
vp run ready
```

- Build the agents defined in `apps/agents/agent.config.ts` (all, or one with `-- --agent <name>`), then check them:

```bash
vp run build
vp run verify
```

`--all` (the default) and `--agent` exclude each other. The build needs stock Bun; `BUN_BIN` points it at a Bun other
than the one on `PATH`. Binaries land in `apps/agents/dist/<name>/<name>`. Repo rules: `AGENTS.md`.

## Agent config

`apps/agents/agent.config.ts` is the only place the agents are defined. Its fields are declared in
`packages/config/src/types.ts` (`Config`, `AgentOptions`, `AgentDefinition`) and validated by `resolveAgents`
(`packages/config/src/resolve.ts`). `defaults` holds the **Shared defaults** (extensions, Pi settings in `settings`,
extension options in `extensionSettings`) that every agent inherits unless it overrides them.

- **Extension names.** A bare name is a first-party package `<scope>/<name>`, where `scope` is set in the config;
  `<scope>/<name>` written out is the same package. A scoped name in another scope (`@other/name`) or `npm:<name>` is a
  third-party extension.
- **Plugins.** Every extension must be a dependency of `@devastion/plugins`.
- **Pi settings** shipped with the binary sit below the user's and the project's `settings.json`. `tool_search` loads the
  tools of MCP servers with `"exposure": "deferred"`.
- **Extension options** shipped with the agent become the binary's `extensions.json` defaults.

## Checks and lint

- **Dependency boundaries** (`lint/boundaries.ts`, dependency-cruiser). Each package's own files import each other
  freely. Code in `packages/`, `apps/` and `tools/` imports a package only through the files its `exports` names. See [Packages](./packages).
- **User directories** (`lint/paths.ts`, Oxlint). Code under `packages/` reads user directories only through Pi's exported
  resolvers, and only `@devastion/config` reads `extensions.json`.
- **UI kit** (`lint/ui.ts`, Oxlint `ui/no-direct-dialogs`). Code under `packages/` asks the user only through
  `@devastion/ui`. See [UI kit](./ui).
- **Unused code** (`knip.config.ts`, `vp run lint:unused`, part of `vp run check`). The entry points knip cannot infer are
  listed per workspace:
  - the scripts that run by path (repo `scripts/`, `lint/`, the repo skills' scripts, `apps/agents` and its
    `agent.config.ts`, the docs' scripts, `development/*.data.ts` and `trend-chart.ts`), and the test files, which Vite+ runs without knip's Vitest plugin seeing them;
  - the catalog pin that satisfies the extensions' Pi peer in development and carries the fork patch;
  - `@devastion/plugins`, which `scripts/build-bin.ts` deploys and nothing imports;
  - test input files, which tests read as data rather than modules;
  - the task projects the evals copy for the model to work on, and the skills' eval fixtures (`skills/*/evals/files/`);
  - the bundled skills' scripts, which agents run by path (`skills/*/scripts/*.js`);
  - every Spoon module's `.ts` (Hammerspoon loads the compiled `.js`, which knip would otherwise resolve instead).
- **Generated files** (`vp run check:generated`). `packages/plugins/plugins.ts` and each Spoon module's compiled `.js` and
  `.d.ts` must match a fresh generation; the check names the command that regenerates a stale file.
- **Spoon metadata** (`vp run check:spoon`, `integrations/hammerspoon/scripts/check-spoon.ts`). Each `spoon.json`
  matches `integrations/hammerspoon/schema/spoon.schema.json`.
- **Bundled resources** (`vp run check:resources`). Every skill in `skills/` and prompt template in `prompts/` has
  frontmatter Pi can load (Pi skips a malformed skill without a warning) and relative links that resolve. It runs the
  bundled write-skill skill's `scripts/validate.sh`. Collisions with extension commands need the binary, so
  `verify-bin.ts` checks those.
- **Skill and prompt eval files** (`vp run check:evals`). Every `skills/<name>/evals/evals.json` and `triggers.json`, and
  every `prompts/evals/<template>.json`, has the shape the evals read; errors name the file and field. See [Evals](./evals#skill-cases).
- **CI** (`.github/workflows/check.yml`). `vp run check` and `vp test`, run by hand (`workflow_dispatch`). The binary
  build, the harness suites and the evals stay local.
- **Review.** `CODING_STANDARDS.md` holds the judgement calls no check can decide; the bundled reviewer subagent and
  review skill apply a repository's `CODING_STANDARDS.md` when it has one.
- **Caching.** Scripts are never cached: `build:bin` and `verify:bin` have side effects, and a cache hit would replay
  their output instead of running them. Tasks without side effects are cached on the files they read.
- **Test suites.** The **Workspace tooling** under `tools/` (harness, evals) is never compiled into an agent. The harness's end-to-end suites run the built agents (`vp run build` first), so they are not part of
  `vp test`, and they run one file at a time to keep machines responsive. The evals are never part of `vp test`,
  `vp run check` or `vp run verify`; their files run one at a time, and the cases within a file up to
  `EVAL_CONCURRENCY` at once.
- **Interactive UI.** Print, JSON and RPC mode skip the theme, startup messages and extensions that need
  `ctx.mode === "tui"`. `sandbox.tui(args)` (`tools/harness/src/tui.ts`) runs the agent in a private tmux server and
  returns `send(keys)`, `screen()`, `option(name)` (a tmux window option, such as `@pi_state`), `waitFor` and `settle`;
  call `close()` when done. Sandboxes start with `radiusIntroShown: true`, since Pi's first-run intro swallows keys.
- **Manual runs.** `node tools/harness/scripts/mock.ts` starts the mock model, a clean sandbox home wired to it, and a
  sink that logs every HTTP request it receives, then prints the `env -i` command that runs the built agent there.
  `--turns <file.json>` scripts the replies (tool calls included); point an extension's outbound URL (for example
  `OTEL_EXPORTER_OTLP_ENDPOINT`) at the sink. Ctrl-C deletes the sandbox.
- **Extension internals.** The reasons behind the extensions' design are in [Build and scripts](./build) and
  [Extension internals](./internals).
