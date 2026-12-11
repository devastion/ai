# @devastion/tools

Model-callable tools that Pi does not ship, one module per tool under `src/<tool>/`, compiled into the agents that list
`tools` in `apps/agents/agent.config.ts`. Every tool returns counts first, then a bounded list that says when it was
truncated, and passes through the safety gate like any other tool call.

- Entry: `src/index.ts`. Options: `src/config.ts`, key `tools` in `extensions.json`, one object per tool; a disabled tool
  is not registered (takes effect on `/reload`).

## `diagnostics`

Type and lint errors for the files the agent changed, as `file:line:column severity rule (checker): message`.

- Target files: the `paths` argument, else the files `write`/`edit` changed in the current session branch (kept in the
  session, so they survive `/reload` and resume) plus the files `git status` reports as changed or untracked.
- Checkers: `tsc` (whole project, filtered to the targets), `oxlint`, `eslint`, `ruff`, `pyright`, `ty` (given the
  target files). Detected from project files unless `diagnostics.checkers` lists them; `diagnostics.commands` replaces a
  command (same output format; ignored in a project file). Python checkers run through `uv run` when `uv.lock` exists.
- Checkers run as child processes from the configured commands, not from model input, so the safety gate does not see
  them.
- The tool's guideline (run diagnostics before saying the work is done) is left out while settle checks are on, since
  they run the same checkers at the end of every run.
- Options: `enabled`, `checkers`, `commands`, `maxItems` (default 50), `timeoutSeconds` (default 180).

## `run_tests`

Runs the relevant tests with the project's runner and returns counts first, then each failure as test, `file:line:column`
and message (a test file that fails to load counts as a failure). Arguments: `paths` (test files or directories; pytest
also takes node ids such as `tests/test_a.py::test_b`), `tests` (names, matched literally), `runner`.

- No arguments: vitest and `vp test` run `related` for the changed files (the same set `diagnostics` uses: session
  write/edit plus `git status`, JS/TS files only); pytest refuses and asks for `paths` or `tests`, so a call never runs the
  whole suite by accident.
- Runners: `vp` (`vite-plus` in `package.json`), `vitest` (`vitest` in `package.json`, a vitest config, or
  `node_modules/.bin/vitest`), `pytest` (`pytest.ini`, `conftest.py`, or a pytest table in `pyproject.toml`, `tox.ini` or
  `setup.cfg`; through `uv run` when `uv.lock` exists). The first detected is used unless `run_tests.runner` or the call
  names one; `run_tests.commands` replaces a runner's command (the test-selecting and report arguments are still
  appended; ignored in a project file). Reports: vitest's JSON reporter, pytest's JUnit XML.
- The runner is spawned with an argv array and no shell; a path or name that starts with `-` is refused, so model input
  cannot become a runner option. Runner commands come from options, not from the model, so the safety gate does not see
  them.
- Options: `enabled`, `runner` (default `auto`), `commands`, `maxItems` (default 20), `timeoutSeconds` (default 300).

## `process`

Background processes, so a dev server or watcher does not block the turn. Actions: `start` (a shell command, interpreted
like `bash`; returns an id at once), `read` (the last `lines` lines, or `sinceLastRead`), `list` (status and exit code of
every process) and `stop` (SIGTERM to the process group, SIGKILL after two seconds).

- `start` goes through the safety gate exactly like `bash` (`safety-gate`'s `commandTools` names `process`).
- Each process runs in its own process group; every group is killed on `session_shutdown`.
- Output lives in a ring buffer of the newest `bufferLines` lines, mirrored to a log file that is rewritten from the
  buffer when it grows past twice that, under `<state dir>/extensions/tools/processes/`; the files are deleted when the
  session ends. Finished processes stay listed (the newest `maxProcesses` of them).
- Options: `enabled`, `maxProcesses` (default 8 running at once), `bufferLines` (default 1000), `maxReadLines` (default
  200).

## `outline`

The symbols of a TS/JS or Python file (exports, classes, functions, methods, types) with line ranges, or for a directory
the symbol count and top-level exports of each file (up to 500 files, `node_modules`, `dist`, `build` and dot directories
skipped).

- `typescript` is not compiled into the agent. The extension writes `outline.mjs` and `outline.py` into
  `<data dir>/extensions/tools/outline/` (rewritten when their content changes) and runs them with the project's `node`,
  which loads the project's own `typescript` from `node_modules`, or with `uv run python` (`ast`).
- The tool is registered at `session_start` only when the working directory has a runtime: `node` on `PATH` and
  `typescript` in a `node_modules` at or above it, or `uv` on `PATH` and a `pyproject.toml`. A later session start in a
  directory without one hides it again.
- Options: `enabled`, `maxItems` (default 200 symbols or files), `timeoutSeconds` (default 60).

## `worktree`

**Task worktrees**: one git worktree and branch per task, so agent work stays out of the checkout the user works in.
Actions: `create`, `list` and `remove`, each but `list` with a `slug` (letters, digits, `.`, `_`, `-`).

- `create` makes the branch `<branchPrefix><slug>` from the current HEAD and the worktree at
  `<main checkout>/<dir>/<slug>`, also when called from a linked worktree. It refuses, creating nothing, when the slug
  or branch name is invalid, `dir` leaves the main checkout, a merge or rebase is in progress, the branch or directory
  exists, or the path is not git-ignored (the result says which line to add to `.gitignore` or `.git/info/exclude`;
  `.git/` is a Protected path, so the tool does not write it).
- Setup: `worktree.setup`, else `./scripts/setup.sh` when the new worktree has an executable one, else nothing. The
  detected script is the repo's own code, so it runs only after the user confirms (UI kit confirm) and is skipped
  without a UI; Pi's project trust does not help here, since a repo without project config counts as trusted. It runs
  as a nested `bash` call (`ctx.executeTool`), so the safety gate checks it like any bash command. A failed setup keeps
  the worktree and returns the output's tail. `setup` is ignored in a project file, and runs without a question.
- The session does not move: extensions cannot change a session's directory. The result gives the commands that start
  the agent in the worktree, `cd <path> && <agent> --fork <session file>` (Pi's `--fork` copies this conversation, and
  so the todo list, into a new session there) and the same without `--fork` for a fresh session. Without a session
  file (`--no-session`) only the fresh command is given.
- `list` reads `git worktree list` and keeps the worktrees directly under `dir`, each with its branch and state
  (`clean`, `dirty` or `missing`). Nothing else is stored.
- `remove` deletes the worktree and keeps its branch; it never pushes. When the worktree has uncommitted changes, or
  its branch has commits on no other branch or remote (or that cannot be determined), it asks the user first (UI kit
  confirm) and refuses without a UI. It refuses to remove the worktree the session runs in. A missing worktree is
  pruned.
- Options: `enabled`, `dir` (default `.worktrees`), `branchPrefix` (default empty), `setup` (default empty).

## Settle checks

Not a tool: before the agent settles (`agent_before_settle`), a **Settle check** runs the diagnostics checkers on the
files `write`/`edit` changed since the user's last prompt. When they report errors (warnings do not count), the report
goes back to the model as a hidden `settle-check` message and the run continues; the user sees a one-line notice.

- Checkers, commands, timeout and `maxItems` come from `diagnostics`, also when the `diagnostics` tool is disabled. With
  `settle_check.tests`, the tests related to those files run too (vitest and `vp test`; pytest is skipped, since it
  has no related-test selection), and failures count as errors.
- At most `maxAttempts` settle checks with errors per prompt: after the last, the agent settles and the user is told
  how many errors remain. A new prompt starts the count again; continuations do not.
- An aborted run skips the settle check (Pi skips `agent_before_settle`). A checker that is not installed is reported
  once and skipped for the rest of the session.
- Pi gives the hook no abort signal once the model has finished, so Esc during a settle check waits for the checkers,
  at most `diagnostics.timeoutSeconds` each.
- Subagents run the same binary, so their runs are settle-checked too, before they report back.
- Options: `enabled` (default `true`), `maxAttempts` (default 3), `tests` (default `false`).

<!--@include: ../.vitepress/options/tools.md-->
