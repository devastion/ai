# Getting started

`%agent%` is a coding agent built from a fork of [Pi](https://github.com/earendil-works/pi): one native binary with
its extensions compiled in. It is built from source.

## Build

Needs Node.js 22.19 or newer, Git, Bash 4.4 or newer, [Bun](https://bun.sh) 1.4.2 or newer and
[Vite+](https://viteplus.dev/guide/) (`vp`).

```bash
git clone https://github.com/devastion/ai.git
cd ai
scripts/setup.sh
vp run build -- --agent %agent%
vp run verify -- --agent %agent%
```

The binary and its assets land in `apps/agents/dist/%agent%/`. Put that directory on your `PATH`, or run the binary
directly:

```bash
apps/agents/dist/%agent%/%agent%
```

## Where it keeps files

| Category | Holds                                          | Directory                    | Fallback              |
| -------- | ---------------------------------------------- | ---------------------------- | --------------------- |
| config   | settings, credentials, themes, prompts, skills | `$XDG_CONFIG_HOME/%xdgName%` | `~/%configDir%`       |
| data     | sessions, installed packages                   | `$XDG_DATA_HOME/%xdgName%`   | `~/%configDir%`       |
| state    | logs, crash records, trust, history, telemetry | `$XDG_STATE_HOME/%xdgName%`  | `~/%configDir%`       |
| cache    | anything safe to delete                        | `$XDG_CACHE_HOME/%xdgName%`  | `~/%configDir%/cache` |

An XDG variable counts only when it is a non-empty absolute path. `%envAgentDir%` (or `--agent-dir`) puts all four in
one directory, with the cache in `<dir>/cache`. Project files live in `%configDir%/` at the project root.

[Telemetry](../extensions/telemetry) is on by default: metadata about each session (durations, tokens, cost, tool
names), never its content, written to the state directory and kept 30 days. Nothing leaves the machine unless you set
an OTLP endpoint.

Next: [Configuration](./configuration).
