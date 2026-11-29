# process

Runs and manages background processes (dev servers, watchers) for the agent. Everything it starts is stopped when the session ends.

## Tool `process`

Actions: `start`, `logs`, `send`, `stop`, `restart`, `list`. Parameters: `action`, `name`, `command`, `cwd`, `ready {pattern?, port?, timeoutSec?}`, `lines` (default 50, max 400), `since` (`last` | `start`), `filter` (regex), `input`.

- Spawns `bash -c` detached with piped stdio. The environment is inherited, plus `FORCE_COLOR=0`, `NO_COLOR=1`, `CI=1` unless `env` in the config overrides them.
- `cwd` is accepted only by `start` and by `restart` with a `command` (default: the project root); `send`, `logs`, `stop`, `list` and `restart` without a command refuse it, and a restart without a command reuses the stored cwd. It is resolved with `realpath` and must stay inside the project's real path; `guard` resolves it the same way before checking the command.
- A start reserves its name and slot before anything is awaited, so parallel starts cannot exceed `maxProcesses` or duplicate a name; a start after shutdown (or during it) is refused and leaves no process.
- When the shell exits, its whole process group gets SIGKILL, so `server &` children do not outlive it. An exit during `send` is returned as an error naming the code. At most `maxProcesses` run at once. Names are kebab-case, 1–32 characters, unique among running processes.
- `ready.port` counts as ready when `127.0.0.1` or `::1` accepts a connection.
- Logs merge stdout and stderr (stderr lines start with `! `), strip ANSI (after a line is complete, so split sequences work), and keep the last 5000 lines. A line still waiting for its newline is held at most 4000 characters, keeping only text after its last `\r`. Lines over 2000 characters end in ` …[cut]`. The full log is at `<tmpdir>/pi-process/<sessionId>/<name>-<startTime>.log` (`pi-process` and the session directory are created `0700` and refused if not owned by this user with mode `0700`; log files are opened `wx`, mode `0600`); files older than 7 days are deleted on `session_start`, using `lstat`.
- A process that exits without the agent stopping it produces a `process:exit` entry and one notice (steer while the agent runs; notification plus `nextTurn` message while idle) with the last 20 lines, token-redacted. At most one notice per process per 10 s; exits inside the window are merged.
- On `session_shutdown` all groups get SIGTERM (2 s grace, then SIGKILL). A Node `exit` handler sends SIGKILL to each group; SIGTERM and SIGHUP do the same and re-raise.

## Dependencies on other extensions

- `guard` must answer the `guard/support/v1` request naming `process`. Without it the tool stays inactive, a warning is shown once and every action is refused.
- While `ssh` is active every action is refused and the tool is deactivated. It is switched back on afterwards only if this extension switched it off; a tool you turned off stays off.

## Commands

`/ps` lists processes (and says the previous session's processes were stopped, on resumed sessions). `/ps logs <name> [n]` (default 40) does not move the `since: last` cursor. `/ps stop <name>|all`. Names complete.

## Config

`<agent dir>/process.json`, global only:

```json
{ "maxProcesses": 8, "bufferLines": 5000, "stopGraceSec": 5, "defaultReadyTimeoutSec": 60, "env": {} }
```

Validation errors are shown at `session_start` and defaults are used.

## Events

Emits `process/status/v1` on every change: `{ running: [{ name, pid, port? }] }`. Status line: `⚙ <n>` while at least one runs.

## Acceptance criteria

| AC | Behaviour | Test |
| --- | --- | --- |
| 1 | Ready by log pattern | `tests/manager.test.ts` AC1 |
| 2 | Ready by port, incl. `::1` | `tests/manager.test.ts` AC2 |
| 3 | Start without a ready check | `tests/manager.test.ts` AC3 |
| 4 | Early exit is an error | `tests/manager.test.ts` AC4 |
| 5 | Ready timeout keeps the process | `tests/manager.test.ts` AC5 |
| 6 | Abort stops the process | `tests/manager.test.ts` AC6 |
| 7 | Start validation: name, duplicate, limit, cwd | `tests/manager.test.ts` AC7, `tests/validate.test.ts` |
| 8 | logs, send, stop, restart, list | `tests/manager-actions.test.ts` AC8 |
| 9 | Registered at load, status line, `process/status/v1` | `tests/index.test.ts` ac9 |
| 10 | Guard handshake, refusal without it | `tests/index.test.ts` ac10, `guard/tests/process.test.ts` |
| 11 | Buffer, ANSI, `\r`, cut lines, dropped lines | `tests/buffer.test.ts` |
| 12 | Log file, modes, 7-day cleanup | `tests/manager-actions.test.ts` AC12, `tests/files.test.ts` |
| 13 | Config validation reported | `tests/config.test.ts`, `tests/index.test.ts` ac13 |
| 14 | Environment, group kill, SIGKILL escalation, unexpected exit | `tests/manager-actions.test.ts` AC14 |
| 15 | Exit notices: steer, nextTurn, throttle, merge, redaction | `tests/index.test.ts` ac15, `tests/notifier.test.ts` |
| 16 | Shutdown and exit handlers | `tests/index.test.ts` ac16, `tests/notifier.test.ts` |
| 17 | Refused while ssh is active | `tests/index.test.ts` ac17 |

The numbering of AC 11–17 is this README's own; the original list was not available to the implementer.
