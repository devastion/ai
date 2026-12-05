# verify-gate

When the agent is about to finish a run that changed files, the extension runs the project's checks (type check, lint, tests). If one fails, it sends the failure back to the model as one message and lets the agent continue, up to `maxRounds` times.

It hooks `agent_before_settle` and continues by returning `{ continue: true, entries: [..., custom_message] }`.

## Overlap with `diagnostics`

`diagnostics` runs type checkers and linters after each `edit` or `write` and appends the errors to the tool result. `verify-gate` runs once per agent run, at the end, and also runs tests and any other command. Both can be on at the same time; `verify-gate` is the last safety net, `diagnostics` the fast feedback.

## Behaviour

- **Changes:** a run counts as changed after a successful `edit` or `write`, or when the Git status fingerprint differs between `agent_start` and the end of the run. The fingerprint includes individual untracked files and hashes their paths, sizes and mtimes. It is a heuristic: ignored files and changes that preserve size and mtime can be missed. If a Git snapshot is unavailable after `bash` runs, the gate warns once per session; outside a Git repository only `edit` and `write` are detected. Truncated Git output and snapshots with more than 10 000 paths are treated as unavailable.
- **Commands:** `commands` in the config replace autodetection. Autodetection reads only `cwd` and **only runs in a trusted project**, because it executes project scripts:
  - A `package.json` `check` script takes precedence when tests are included; otherwise scripts `typecheck`, `lint`, `test` are used (the npm placeholder test script is skipped). The declared npm, pnpm or yarn package manager is used, defaulting to npm.
  - `pyright`, `ruff check --no-fix` and `pytest -q -x` from `.venv/bin`, when the project configures them (`pyrightconfig.json` or `[tool.pyright]`, `ruff.toml` or `[tool.ruff]`, `pytest.ini` or `[tool.pytest…]`) and the binary exists.
  - A Makefile `check:` target (`make check`), only when nothing else is found.
  - `includeTests: false` drops `test` and `pytest` and prevents selection of the package `check` script. A fallback Makefile `check` can still include tests.
- **Run:** checks run in order, without a shell, and stop at the first failure. A timeout (`timeoutSec`, per command or global, default 300) counts as a failure. Missing binaries produce a notice once per check and executable, are retried on later runs, and yield a partial result rather than a pass.
- **Message:** the failing check's output is reduced to error lines with context plus the last `outputLines` lines, without ANSI codes, at most 4 KB. The captured output is written to a unique private file under `<tmpdir>/pi-verify-gate-*/output.log`. Logs may contain sensitive output and remain until the user or system removes the temporary directory. If logging fails, the filtered output is still reported.
- **Rounds:** `round` resets on every user prompt. When the checks still fail after `maxRounds` continuations (also with `maxRounds` 0), the run settles, the status shows `✗ checks` and a notice names the check and the log. That notice is display-only; the model does not see it.
- **Abort:** Esc may suppress continuation, but may not interrupt a check already running at the settle boundary: the host may not provide an abort signal there. Checks remain bounded by their timeout. Session shutdown aborts the local signal.
- **ssh:** nothing runs while an ssh session is active (status `checks off (ssh)`).

## Status

`… checks` while running, `✓ checks`, `⚠ checks skipped`, `✗ checks`, `checks off`, `checks off (ssh)`. Cleared on `session_start`. A continuation that makes no changes leaves the failure unresolved and shows a warning.

## Configuration

Global: `<agent dir>/verify-gate.json`. Project: `<cwd>/<CONFIG_DIR_NAME>/verify-gate.json`, read only for a trusted project; it overrides the global file per key. An invalid value falls back to the default and shows one warning that names the key.

| Key | Default | Meaning |
| --- | --- | --- |
| `enabled` | `true` | Turn the gate on or off |
| `maxRounds` | `2` | Continuations per user prompt, 0–5 |
| `timeoutSec` | `300` | Timeout per command |
| `autoDetect` | `true` | Detect commands when `commands` is unset |
| `includeTests` | `true` | Keep `test` and `pytest` among detected commands |
| `outputLines` | `40` | Trailing lines kept from a failing check |
| `commands` | unset | `[{ "name": "lint", "cmd": ["npm", "run", "-s", "lint"], "timeoutSec": 60 }]` |

## Commands

- `/verify-gate`: enabled state, commands and their source (config or auto-detected), `maxRounds`, last result.
- `/verify-gate run`: run the checks now, with or without changes. The result is shown to you only and never continues the agent.
- `/verify-gate off` and `/verify-gate on`: for this session only.
