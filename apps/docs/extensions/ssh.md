# @devastion/ssh

Runs the agent's file and shell tools on a remote host over SSH, while the agent itself runs locally. Compiled into the
agents that list `ssh` in `apps/agents/agent.config.ts`. Built on Pi's SSH example
(`examples/extensions/ssh.ts`, MIT).

- Entry: `src/index.ts`; the `ssh` processes and tool operations: `src/remote.ts`; parsing the target and mapping
  paths: `src/target.ts`.
- Options: `src/config.ts`, key `ssh` in `extensions.json`:
  - `enabled` (default `true`; takes effect on `/reload`).
  - `localTools`: tools that may still run under `--ssh` besides the remote ones (default: `todo`, `question`,
    `tool_search` and the web tools).

## Usage

```sh
agent --ssh user@host          # remote working directory: the login directory (`pwd` on the host)
agent --ssh user@host:/srv/app # remote working directory: /srv/app
```

When the target does not parse, or (for `user@host` without a path) the host cannot be reached, startup reports the
error and every tool call is blocked for the rest of the session, so the agent never falls back to working locally. With
`user@host:/path` startup makes no SSH call, so an unreachable host shows up as an error on each remote tool call.

The host needs key-based authentication (SSH runs with `BatchMode=yes`, so it never prompts), a POSIX login shell (commands
run through it, never through `bash`), `cat`, `test`, `mkdir` and `file`. Connections time out after 10 seconds. The status line shows `ssh host:/path`.

## What runs where

| Runs on the remote host                                             | Stays local                                                        |
| ------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `read`, `write`, `edit`, `bash`, and the user's `!` / `!!` commands | the agent, the model requests, the session, `AGENTS.md` and skills |

- Paths under the local working directory map to the remote working directory; relative paths resolve against it;
  other absolute paths are used as they are on the host.
- The model is told the remote working directory and host in the system prompt's `cwd` section.
- Every other tool call is blocked while `--ssh` is active, unless `localTools` names it: `grep`, `find` (pi-fff's,
  in its default override mode), `ls`, `ffgrep`, `fffind`, `diagnostics`, `run_tests`, the context-mode tools and subagents would act on the local machine.
  The block reason tells the model to use `bash`, which runs on the host.
- The safety gate still checks every call (it sees the same `tool_call` events), but it resolves paths against the
  local working directory, so path rules apply to the local reading of a remote path.

<!--@include: ../.vitepress/options/ssh.md-->
