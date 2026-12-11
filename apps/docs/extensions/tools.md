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
- Checkers: `tsc` (whole project, filtered to the targets), `oxlint`, `eslint`, `ruff`, `pyright`, `ty`, `shellcheck`
  (given the target files; `shellcheck` runs only when the targets include `.sh` or `.bash` files, never on a directory
  target, and reports warnings and errors, not info or style). Detected from project files (`shellcheck`: a `.shellcheckrc`, or the binary on `PATH`, since shell projects
  rarely carry a config file) unless `diagnostics.checkers` lists them; `diagnostics.commands` replaces a
  command (same output format; ignored in a project file). Python checkers run through `uv run` when `uv.lock` exists.
- Checkers run as child processes from the configured commands, not from model input, so the safety gate does not see
  them.
- The tool's guideline (run diagnostics before saying the work is done) is left out while settle checks are on, since
  they run the same checkers at the end of every run.
- Options: `enabled`, `checkers`, `commands`, `maxItems` (default 50), `timeoutSeconds` (default 180).

## `run_tests`

Runs the relevant tests with the project's runner and returns counts first, then each failure as test, `file:line:column`
and message (a test file that fails to load counts as a failure). Arguments: `paths` (test files or directories; pytest
also takes node ids such as `tests/test_a.py::test_b`), `tests` (names, matched literally), `runner`, `coverage`.

- No arguments: vitest and `vp test` run `related` for the changed files (the same set `diagnostics` uses: session
  write/edit plus `git status`, JS/TS files only); pytest refuses and asks for `paths` or `tests`, so a call never runs the
  whole suite by accident.
- Runners: `vp` (`vite-plus` in `package.json`), `vitest` (`vitest` in `package.json`, a vitest config, or
  `node_modules/.bin/vitest`), `pytest` (`pytest.ini`, `conftest.py`, or a pytest table in `pyproject.toml`, `tox.ini` or
  `setup.cfg`; through `uv run` when `uv.lock` exists). The first detected is used unless `run_tests.runner` or the call
  names one; `run_tests.commands` replaces a runner's command (the test-selecting and report arguments are still
  appended; ignored in a project file). Reports: vitest's JSON reporter, pytest's JUnit XML.
- `coverage: true` also reports, after the failures, which changed lines of the changed source files (the same touched
  set, JS/TS for vitest and `vp test`, Python for pytest, pytest's test files left out) the tests did not run, as line
  ranges per file, and names the files no test loaded (counted apart, since their executable lines are unknown). Changed lines come from `git diff -U0 HEAD`; an untracked file,
  or one outside git, counts every line. Only executable lines count. vitest gets `--coverage.enabled=true
  --coverage.reporter=json` with one `--coverage.include` per changed file (a file the project's coverage config
  excludes, such as a test file, is absent from the report and skipped); pytest gets `--cov --cov-report=json:<file>`.
  The report goes to a temporary directory. The project needs a coverage provider (`@vitest/coverage-v8` or
  `-istanbul`, or `pytest-cov`); without one, the result says so.
- The runner is spawned with an argv array and no shell; a path or name that starts with `-` is refused, so model input
  cannot become a runner option. Runner commands come from options, not from the model, so the safety gate does not see
  them.
- Options: `enabled`, `runner` (default `auto`), `commands`, `maxItems` (default 20), `timeoutSeconds` (default 300).

## `process`

Background processes, so a dev server or watcher does not block the turn. Actions: `start` (a shell command, interpreted
like `bash`; returns an id at once), `read` (the last `lines` lines, or `sinceLastRead`), `list` (status and exit code of
every process) and `stop` (SIGTERM to the process group, SIGKILL after two seconds).

- `waitFor` (a regular expression) on `start` or `read` holds the call until an output line after the last read matches
  it (an unfinished line counts, so a prompt without a newline matches), the process ends, `timeoutSeconds` pass
  (default 30, at most `maxWaitSeconds`) or the turn is aborted. Each line is tested once; the pattern is compiled
  before `start`, so an invalid one starts nothing. The result names which, then shows the output like
  `read`; a timeout leaves the process running. This replaces polling `read` for a dev server's ready line.
- `start` goes through the safety gate exactly like `bash` (`safety-gate`'s `commandTools` names `process`).
- Each process runs in its own process group; every group is killed on `session_shutdown`.
- Output lives in a ring buffer of the newest `bufferLines` lines, mirrored to a log file that is rewritten from the
  buffer when it grows past twice that, under `<state dir>/extensions/tools/processes/`; the files are deleted when the
  session ends. Finished processes stay listed (the newest `maxProcesses` of them).
- Options: `enabled`, `maxProcesses` (default 8 running at once), `bufferLines` (default 1000), `maxReadLines` (default
  200), `maxWaitSeconds` (default 300).

## `outline`

The symbols of a TS/JS or Python file (exports, classes, functions, methods, types) with line ranges, or for a directory
the symbol count and top-level exports of each file (up to 500 files, `node_modules`, `dist`, `build` and dot directories
skipped).

- `package` instead of `path` outlines an installed npm package (TS/JS only), so the model checks the API of the
  version in `node_modules` instead of recalling another one. The name may carry a subpath (`zod`, `@scope/pkg/sub`);
  anything else (`..`, absolute paths) is refused. The package is found in the nearest `node_modules` at or above the
  working directory; its entry is the `types` condition of the matching `exports` entry, else `types`/`typings`, else a
  declaration beside the JavaScript entry, else `@types/<name>`, else the JavaScript entry itself (the result says
  so). The entry is outlined in full, then the files it re-exports with relative paths (followed transitively, at most
  50, never outside the package) are listed one line each, like a directory.
- `typescript` is not compiled into the agent. The extension writes `outline.mjs` and `outline.py` into
  `<data dir>/extensions/tools/outline/` (rewritten when their content changes) and runs them with the project's `node`,
  which loads the project's own `typescript` from `node_modules`, or with `uv run python` (`ast`).
- The tool is registered at `session_start` only when the working directory has a runtime: `node` on `PATH` and
  `typescript` in a `node_modules` at or above it, or `uv` on `PATH` and a `pyproject.toml`. A later session start in a
  directory without one hides it again.
- Options: `enabled`, `maxItems` (default 200 symbols or files), `timeoutSeconds` (default 60).

## `references`

A TS/JS symbol's definition and every reference to it across the project, from the TypeScript language service, so
imports, renamed imports (`import { total as sum }`) and a local that shadows the name are told apart, unlike text
search. Arguments: `path` (a file where the symbol is defined or used), `symbol` (the identifier; `Cart.total` picks
the `total` inside the class, interface, namespace or object named `Cart`) and `line` (which occurrence, when the name
appears more than once; default: its declaration in the file, else its first occurrence). A `line` without the name,
or a qualifier with no such member, is refused with what would work.

- The result gives the definition first, then counts, then each reference as `L<line>:<column>` and the line's text,
  grouped by file and marked `[definition]`, `[import]` or `[write]`. References inside `node_modules` are left out
  unless the symbol itself lives there.
- Which files are searched: the nearest `tsconfig.json` (or `jsconfig.json`) above the file, with its project
  references followed, so a solution-style config works; without one, every TS/JS file under the working directory
  (`node_modules`, `dist` and `build` skipped). A package that imports the symbol under its own tsconfig, without being
  referenced, is not searched; the header's file count shows what was. Each call loads the project afresh, so a large
  one takes seconds.
- Like `outline`, `typescript` is not compiled into the agent: the extension writes `references.mjs` into
  `<data dir>/extensions/tools/references/` and runs it with the project's `node` and its own `typescript`. The tool is
  registered at `session_start` only when the working directory has that runtime.
- Options: `enabled`, `maxItems` (default 100 references), `timeoutSeconds` (default 120).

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
