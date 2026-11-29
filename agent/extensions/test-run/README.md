# test-run

Registers the `test_run` tool: it runs the project's tests and returns a summary plus each failure with file, line and message, instead of the raw runner output. Runners: vitest, jest, `node --test` and pytest. The runner writes a machine-readable report to `<tmpdir>/pi-test-run/<sessionId>/` and the extension parses it.

## Tool

`test_run({ targets?, name?, failed?, timeoutSec? })`

- `targets`: test files or directories inside the working directory. Targets in different projects run as separate runs, one per root. A target that starts with `-` (the runner would read it as a flag) or that lies outside the working directory (absolute or `..`) is refused with an error naming it; an absolute path inside the working directory is accepted and passed as a relative path.
- `name`: run only tests whose name matches (a regular expression; for pytest a `-k` expression). vitest and jest get `-t <name>`, or `--testNamePattern=<name>` when the name starts with `-`; a pytest expression that starts with `-` is refused.
- `failed: true`: re-run only what failed in the previous call. It takes precedence over `targets` and `name`.
- `timeoutSec`: one deadline for the whole call, shared by all roots (default 600, at most 1800).

The result is `isError: false` when tests ran, even if some failed. It is an error when nothing ran and the exit code is not zero, when the runner exits non-zero although the report lists no failure (the result shows `exit N` and the output tail), on timeout (even if a report exists), on a crash without a report (last 40 lines of output), when a test file fails to load (load errors), when a target or name is refused, and on abort. `durationMs` is wall-clock time of the runner, not the sum of test durations; across several roots it is the sum of the roots' run times. A missing binary is named instead of a bare exit code. No detected runner gives an `unsupported` answer (use bash).

## Detection and launching

The runner comes from config files and dependencies (a config file beats a dependency of another runner), `node --test` from the globs of the `test` script. The package manager comes from the lockfile. When `node_modules/.bin/<runner>` or `.venv/bin/pytest` exists, the binary runs directly, so an abort reaches the real process. Otherwise the extension falls back to `pnpm exec`, `npx`, `uv run` or `python -m`.

Runner flags added beyond the minimal spec: `--testLocationInResults`, `--onlyFailures` (jest), `--junitxml`, `-o junit_family=xunit1`, `--lf` (pytest). CI variables (`CI=1`, `FORCE_COLOR=0`, `NO_COLOR=1`) are set through `env`.

## Commands

- `/test-run`: shows the last `test_run` result.
- `/test-run detect`: shows the runner, root and command that detection finds for this directory, and the project override if there is one. When an override file exists but the project is untrusted, it says `ignored: untrusted project`.

## Config

`~/.pi/agent/test-run.json` (global only), invalid keys are dropped with a warning:

| Key | Default | Meaning |
| --- | --- | --- |
| `maxFailures` | 20 | Failures listed before the result points at the full report (1–500) |
| `messageLines` | 8 | Lines kept of each failure message (1–500) |
| `defaultTimeoutSec` | 600 | Deadline when the call gives none (1–1800) |

Reports older than 7 days are deleted on `session_start`.

### Project override

`<cwd>/.pi/test-run.json`, read per call and **only in a trusted project**: `{ "runner", "command": [words with {report} and {targets}], "cwd?", "env?" }`. It replaces detection; `runner` selects the report format and parser. An invalid file is an explicit error.

## Trust

Tests execute repository code, exactly like `bash` does. The guard does not inspect `test_run`: it neither checks the command nor the tests that run. Use the tool, and especially the override, only in projects you trust. Targets and `name` are checked so that they cannot be read as runner flags, but the test code itself is not restricted.

## Events

After each run that produced a report the extension emits `test-run/result/v1` (`TEST_RUN_RESULT_EVENT`, type `TestRunResult` in `@devastion/pi-lib`: `runner`, `failed`, `passed`, `skipped`, `durationMs`, `failures`) and the metric `test-run`/`result` (`runner`, `failed`, `passed`, `durationMs`).

## Limits

- **Abort:** the extension kills the process it started, not its process group. With a wrapper (`pnpm exec`, `npx`, `uv run`) children may outlive an abort; this is why the binary is run directly when it exists.
- One deadline is shared by all roots, which run one after another.

## Tested versions

Real fixtures: vitest 5.1.2 and node 26.13.1. pytest is not installed here: its JUnit `line` attribute is treated as 0-based (+1 is added), which is **unverified against a real pytest**. The jest and pytest fixtures are **hand-written** (marked as such in `tests/fixtures`); their flags `--testLocationInResults`, `--onlyFailures`, `--junitxml`, `-o junit_family=xunit1` and `--lf` were **not verified** against the tools' `--help`.
