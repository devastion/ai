# User directories (XDG)

Get directories only from the resolvers `@earendil-works/pi-coding-agent` exports. They read the environment on each call;
do not cache their result in a module-level constant (`--agent-dir` is applied after modules load).

| Category | Resolver                                       | Holds                                          | Variable set                 | Fallback              |
| -------- | ---------------------------------------------- | ---------------------------------------------- | ---------------------------- | --------------------- |
| config   | `getConfigDir()` (`getAgentDir()` is an alias) | settings, credentials, themes, prompts, skills | `$XDG_CONFIG_HOME/<xdgName>` | `~/<configDir>`       |
| data     | `getDataDir()`                                 | sessions, installed packages, bin              | `$XDG_DATA_HOME/<xdgName>`   | `~/<configDir>`       |
| state    | `getStateDir()`                                | logs, crash records, trust, history            | `$XDG_STATE_HOME/<xdgName>`  | `~/<configDir>`       |
| cache    | `getCacheDir()`                                | anything safe to delete                        | `$XDG_CACHE_HOME/<xdgName>`  | `~/<configDir>/cache` |

`<xdgName>` is the agent's `configDir` (`apps/agents/agent.config.ts`) without its dot. A variable counts only when it is a non-empty absolute path.
`<NAME>_CODING_AGENT_DIR` (`--agent-dir`) puts all four in that directory (cache in `<dir>/cache`).

An extension keeps its files under `<category>/extensions/<extension-name>/`, for example
`join(getDataDir(), 'extensions', 'hello-world', 'greetings.json')` (`packages/hello-world/src/index.ts`). Create
directories when first writing, with `mkdir(dir, { recursive: true })`.

Forbidden in `packages/**`: importing `os`/`node:os`, `os.homedir()`, `process.env.HOME`, `USERPROFILE`, any `XDG_*`
variable, and paths starting with `~/`. They bypass the resolvers, so files land outside the user's chosen directories and
`--agent-dir` stops isolating profiles. Oxlint enforces this (`vite.config.ts` overrides and the `paths/no-home-dir` rule
in `lint/paths.ts`) in `vp run check`.
