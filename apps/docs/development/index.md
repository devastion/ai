# Development

Needs Node.js 22.19 or newer, Git, Bash 4 or newer, [Bun](https://bun.sh) 1.4.2 or newer and
[Vite+](https://viteplus.dev/guide/) (`vp`).

- Set up a fresh clone (dependencies, Pi from npm with the fork patches), and again after pulling:

```bash
scripts/setup.sh
```

- Check everything is ready:

```bash
vp run ready
```

- Build the agents defined in `apps/agents/agent.config.ts` (all, or one with `-- --agent <name>`), then check them:

```bash
vp run build
vp run verify
```

Binaries land in `apps/agents/dist/<name>/<name>`. Repo rules: `AGENTS.md`.

## Agent config

`apps/agents/agent.config.ts` is the only place the agents are defined. Its fields are documented in
`packages/config/src/types.ts`.

- **Extension names.** A bare name is a first-party package `<scope>/<name>`, where `scope` is set in the config. A
  scoped npm name (`@scope/name`) or `npm:<name>` is a third-party extension.
- **Plugins.** Every extension must be a dependency of `@devastion/plugins`.
- **Pi settings** shipped with the binary sit below the user's and the project's `settings.json`. `tool_search` loads the
  tools of MCP servers with `"exposure": "deferred"`.
- **Extension options** shipped with the agent become the binary's `extensions.json` defaults.

## Checks and lint

- **Dependency boundaries** (`lint/boundaries.ts`, dependency-cruiser). Each package's own files import each other
  freely. Other code imports a package only through the files its `exports` names. See [Packages](./packages).
- **User directories** (`lint/paths.ts`, Oxlint). Code under `packages/` reads user directories only through Pi's exported
  resolvers, and only `@devastion/config` reads `extensions.json`.
- **Unused code** (`knip.config.ts`, `vp run lint:unused`). The entry points knip cannot infer are listed per workspace:
  - the scripts that run by path, and the test files, which Vite+ runs without knip's Vitest plugin seeing them;
  - the catalog pin that satisfies the extensions' Pi peer in development and carries the fork patch;
  - `@devastion/plugins`, which `scripts/build-bin.ts` deploys and nothing imports;
  - test input files, which tests read as data rather than modules;
  - the task projects the evals copy for the model to work on.
- **Caching.** Scripts are never cached: `build:bin` and `verify:bin` have side effects, and a cache hit would replay
  their output instead of running them. Tasks without side effects are cached on the files they read.
- **Test suites.** The harness's end-to-end suites run the built agents (`vp run build` first), so they are not part of
  `vp test`, and they run one file at a time to keep machines responsive. The evals are never part of `vp test`,
  `vp run check` or `vp run verify`, and cases run one at a time.
- **Extension internals.** The reasons behind the extensions' design are in [Build and scripts](./build) and
  [Extension internals](./internals).
