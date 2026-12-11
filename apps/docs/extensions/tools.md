# @devastion/tools

Model-callable tools that Pi does not ship, one module per tool under `src/<tool>/`, compiled into the agents that list
`tools` in `apps/agents/agent.config.ts`. Every tool returns counts first, then a bounded list that says when it was
truncated, and passes through the safety gate like any other tool call.

- Entry: `src/index.ts`. Options: `src/config.ts`, key `tools` in `extensions.json`, one object per tool; a disabled tool
  is not registered (takes effect on `/reload`).

## Project files and trust

The `diagnostics` checkers, settle checks and language servers run as child processes outside the safety gate, so a
project's own config cannot choose what they run, and an untrusted project's own binaries never run.

- A project's `extensions.json` (read only in a trusted project) cannot set `diagnostics.commands`, `diagnostics.checkers`, `run_tests.commands`,
  `run_tests.runner`, `git.commit`, `git.finish`, `git.worktree.setup`, `lsp.servers` or `lsp.envAllowlist` (they are ignored), and can set
  `settle_check.tests` only to `false`: a project may turn the settle-check tests off, never on.
- In a project Pi does not trust (`ctx.isProjectTrusted()`): checkers and language servers use only binaries on `PATH`,
  never the project's `node_modules/.bin` or `.venv/bin` and never `uv run`; `eslint` is skipped and reported as
  `incomplete`, since its `eslint.config.*` is code; and settle checks do not run. `commands` and `servers` from the
  user's own `extensions.json` still apply. Trusted projects get the behaviour described below.

## `diagnostics`

Type and lint errors for the files the agent changed, as `file:line:column severity rule (checker): message`.

- Target files: the `paths` argument, else the files `write`/`edit` changed in the current session branch (kept in the
  session, so they survive `/reload` and resume) plus the files `git status` reports as changed or untracked.
- Checkers: `tsc` (whole project, filtered to the targets), `oxlint`, `eslint`, `ruff`, `pyright`, `ty`, `shellcheck`
  (given the target files; `shellcheck` runs only when the targets include `.sh` or `.bash` files, never on a directory
  target, and reports warnings and errors, not info or style). Detected from project files (`shellcheck`: a `.shellcheckrc`, or the binary on `PATH`, since shell projects
  rarely carry a config file) unless `diagnostics.checkers` lists them; `diagnostics.commands` replaces a
  command (same output format). JS checkers prefer the project's `node_modules/.bin`, and Python checkers run through
  `uv run` when `uv.lock` exists (trusted projects only, see [Project files and trust](#project-files-and-trust)).
- Checkers run as child processes from the configured commands, not from model input, so they run outside the safety
  gate, which does not see them.
- Language servers: with `lsp.enabled`, every target file a language server handles is also checked by it (see
  [`lsp`](#lsp)), and its errors and warnings are added as checker `lsp:<language>` (hints and information are left
  out). They add to the checkers above and replace none. A problem that a checker and a language server both report
  (same file, position, severity and message) is one entry, listed as `(tsc, lsp:typescript)`; the rule shown is the first
  checker's. A `checkers` argument runs only those checkers and no language
  server. A server that sent no diagnostics in time is reported as `incomplete` and is never counted among the checkers
  that ran.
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
- Runners: `vp` (`vite-plus` in `package.json`, or `node_modules/.bin/vp`), `vitest` (`vitest` in `package.json`, a vitest config, or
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
like `bash`; returns an id at once), `read` (the last `lines` lines, 50 without it, or `sinceLastRead`), `list` (status and exit code of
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
the symbol count and top-level exports of each file (up to 500 files, `node_modules`, `dist`, `build`, `__pycache__`, `venv` and
dot directories skipped).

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
  `typescript` in a `node_modules` at or above it, or `uv` on `PATH` and a `pyproject.toml` or `uv.lock` in the working directory. A later session start in a
  directory without one hides it again.
- Options: `enabled`, `maxItems` (default 200 symbols or files), `timeoutSeconds` (default 60).

## `references`

A symbol's definition and every reference to it across its language server's workspace, in every language `lsp` has a
server for, so imports, renamed imports (`import { total as sum }`) and a local that shadows the name are told apart,
unlike text search. Arguments: `path` (a file where the symbol is defined or used), `symbol` (the identifier; `Cart.total`
picks the `total` inside the symbol named `Cart` in the file's symbol tree) and `line` (which occurrence, when the name
appears more than once; default: its declaration in the file, else its first occurrence). A `line` without the name,
or a qualifier with no such member, is refused with what would work.

- The result gives the definition first, then counts, then each reference as `L<line>:<column>` and the line's text,
  grouped by file and marked `[definition]`, `[import]` or `[write]`. The header names the server and workspace that
  were searched.
- How it asks the server: the symbol's position comes from the file's text and symbol tree, then one `definition` and one
  `references` request, then one `documentHighlight` request per file with a reference, whose write highlights give
  `[write]`. `[definition]` comes from the definition result. `[import]` is a guess from the line's text (`import …`,
  `from … import …`, `require(…)`), because language servers do not report it.
- It needs `lsp` enabled: it uses the same servers, workspaces, start rules and failures (a missing server returns the
  install hint). Unlike the `lsp_*` tools it is not deferred. `timeoutSeconds` is the limit for the whole call.
- Options: `enabled`, `maxItems` (default 100 references), `timeoutSeconds` (default 120).

## `lsp`

Language servers for code files: four lookup tools, `/lsp`, and their diagnostics in the `diagnostics` tool and
settle checks. Code in `src/lsp/`: `client.ts` (JSON-RPC over stdio), `servers.ts` (which server for which file),
`manager.ts` (one server per language and workspace), `env.ts` (the environment a server gets), `protocol.ts` (LSP
types), `check.ts` (diagnostics), `format.ts`, `index.ts` (tools and command). Each request times out after 30 s.

- Tools: `lsp_hover` and `lsp_definition` (`file`, `line`, `column`), `lsp_document_symbols` (`file`),
  `lsp_find_symbol` (`file`, `query`, `kinds`, `exact`, `topLevelOnly`, `maxResults`). The descriptions of
  `lsp_definition`, `lsp_document_symbols` and `lsp_find_symbol` tell the model to try `outline` and `references` first
  and to use these when those cannot answer (a language `outline` does not support, an exact position, a kind filter).
  Lines and columns
  are 1-based, in arguments and results alike. The tools are `deferred` in the `lsp` namespace: the model does not see
  them until `tool_search` finds them, so they cost no prompt space until used. They are read-only and annotated so.
- Languages and servers, by file extension: TypeScript and JavaScript, Python, Rust (`rust-analyzer`), Go (`gopls`),
  Ruby (`solargraph`), Java (`jdtls`), Lua (`lua-language-server`), Svelte (`svelteserver`). In a trusted project, a
  server binary in `node_modules/.bin` at or above the workspace wins over `PATH`; in an untrusted one, every
  project-local step below is skipped and only `PATH` counts.
  - TypeScript: a project-local TypeScript 7 runs `tsc --lsp --stdio`; else a TypeScript 7 `tsc` on `PATH` runs the
    same; else `typescript-language-server` (project-local, then `PATH`); else nothing is found and the not-found
    message names `tsc` with the install hint. The global TypeScript 7 is used even when the project has its own
    TypeScript 6, which upstream never does. A project on TypeScript 6 therefore gets the global TypeScript 7 rather than
    no server, and `typescript-language-server` is only a fallback. Set `servers.typescript` to choose another command.
  - Python: `pythonServer`; `auto` takes the first found of `pylsp`, `basedpyright`, `pyright`, each in a `.venv/bin` or
    `node_modules/.bin` at or above the workspace first, then on `PATH`.
  - `servers.<language>` replaces the choice with a command (argv).
- The workspace is the nearest directory with a project file (`tsconfig.json`, `package.json`, `pyproject.toml`,
  `go.mod`, `Cargo.toml`, …), else with a repository marker (`.git`, a lockfile), else the working directory. A server
  runs per language and workspace, so in a monorepo each package with its own `package.json` gets its own server.
- A server starts on the first request for one of its files, also from a settle check, and stops after
  `idleTimeoutSeconds` unused (300; 0 never), on `/lsp restart` and at session end. A server that exits is started again
  on the next request. One that fails to start is remembered, and its error returned, until `/lsp restart`.
- Servers start automatically and run outside the safety gate, like the `diagnostics` checkers. A repository's own
  `node_modules/.bin` or `.venv` binary is its code, so it is used only when Pi trusts the project.
- A server gets only the environment variables in a base set (`PATH`, `HOME`, `USER`, `LOGNAME`, `SHELL`, `LANG`,
  `LC_*`, `TERM`, `COLORTERM`, `TMPDIR`, `TMP`, `TEMP`, `CI`, `NO_COLOR`, `FORCE_COLOR`) plus `envAllowlist`.
- Diagnostics: the file is opened (or its new text sent), then the client waits up to `waitMs` (1500) for the server's
  diagnostics for that version of the file, pulled when the server supports it, else pushed. Diagnostics for an older
  version are ignored. No answer in time makes the file `incomplete`: the report says so and never calls it clean.
- `/lsp` or `/lsp status` shows running, failed and not-yet-started servers with their commands (a scroll view; a
  notification without a UI). `/lsp restart [language|all]` stops them; without an argument it asks which (UI kit
  select).
- `servers` and `envAllowlist` are ignored in a project file: a repository could otherwise run a command of its choice
  or receive more of the environment.
- Ported from [`@spences10/pi-lsp`](https://github.com/spences10/my-pi/tree/main/packages/pi-lsp) 0.1.0 (MIT, Scott
  Spence). Left out: its project-binary trust prompt (it imports a package that is not installed), its
  `pi-tui-modal` screens (replaced by the UI kit), its `lsp_diagnostics` tools and `turn_end` diagnostics message
  (the `diagnostics` tool and settle checks do that job), and its system-prompt section. Changed: 1-based positions,
  per-extension language ids (`typescriptreact`, `javascript`, …), the TypeScript fallback above, options in place of
  its `MY_PI_LSP_*` variables, and a server that exited is restarted instead of failing every request.
- Options: `enabled` (default `true`), `idleTimeoutSeconds`, `waitMs`, `pythonServer` (default `auto`),
  `envAllowlist` (default empty), `servers` (default empty).

## `git`

Git for the agent, as structured tools, so it does not drive `git` through `bash`. The library behind them is
`tools/git` (`@devastion/git`); the tools are in `packages/tools/src/git/`. Every tool takes an optional `worktree`
(a Task worktree slug): the operation then runs in that worktree, without moving the session.

Read tools, output capped to `maxOutputBytes` and `maxLines` (the result says what was cut):

- `git_status`: branch, upstream, ahead and behind, staged, unstaged, untracked and conflicted files. In a Task
  worktree it adds the task's progress against its base.
- `git_diff`: a per-file stat, then the patch (`stat: true` for the stat only). `staged`, `revision` and `paths` narrow it.
- `git_log`, `git_show`, `git_blame`, `git_branch`: commits, one commit, who last changed each line, local branches with
  their upstream and the worktree each is checked out in.

Write tools. None of them uses `--no-verify`, `--amend` or a force; hooks run.

- `git_stage`: `stage` or `unstage` paths, or `patch` (a unified diff applied to the index with `git apply --cached`,
  for hunks). It never changes the working tree.
- `git_commit`: commits what is staged with the message. It refuses with nothing staged, an empty message, or a merge
  or rebase in progress. It asks the user first (`git.commit.confirm`, default `always`; a project file cannot change
  it), and refuses without a UI. A failing hook stops the commit and its output is returned.
- `git_merge`: `from_base` merges the base into the Task branch (used when its commits are published); `land`
  fast-forwards the base to the Task branch, after the user confirms; `continue` and `abort` finish or cancel a merge
  that stopped on conflicts (`abort` asks). `land` refuses unless the base is an ancestor of the branch and the base
  checkout is clean. If the base is checked out in a worktree, it fast-forwards there; otherwise it moves the ref
  only if the ref still holds the value it had at the check.
- `git_rebase`: `onto_base` replays the Task branch onto its base, with `autosquash` optional. It refuses when the
  branch already contains the base, records a backup ref first (`git.rebase.backupRefs`, default on), and asks the
  user before rewriting commits already on a remote. `continue` refuses while files still conflict; `skip`, `abort`
  and `undo` ask (`undo` returns the branch to its newest backup ref).
- A merge or rebase that stops on conflicts returns a report: the operation, each conflicted file with its kind
  (both modified, deleted by one side, added by both), the number of conflict hunks, and the commits on each side
  since the merge base.

Task worktrees, `git_worktree`: one git worktree and branch per task, so agent work stays out of the checkout the user
works in. The worktree is created under `dir`, which must be git-ignored.

- `create` (`slug`, optional `base`, default HEAD) makes the branch `<branchPrefix><slug>` and the worktree at
  `<main checkout>/<dir>/<slug>`, also when called from a linked worktree. It records the base in
  `branch.<name>.taskBase`, which the other actions use. It refuses, creating nothing, when the slug or branch name is
  invalid, `dir` leaves the main checkout, a merge or rebase is in progress, the branch or directory exists, the
  base is not a commit, or the path is not git-ignored (the result says which line to add to `.gitignore` or
  `.git/info/exclude`; `.git/` is a Protected path, so the tool does not write it).
- Setup: `git.worktree.setup`, else `./scripts/setup.sh` when the new worktree has an executable one, else nothing. The
  detected script is the repo's own code, so it runs only after the user confirms (UI kit confirm) and is skipped
  without a UI. It runs as a nested `bash` call (`ctx.executeTool`), so the safety gate checks it like any bash
  command. A failed setup keeps the worktree and returns the output's tail. `setup` is ignored in a project file.
- The session does not move. The result gives the commands that start the agent in the worktree,
  `cd <path> && <agent> --fork <session file>` (Pi's `--fork` copies this conversation into a new session there) and
  the same without `--fork` for a fresh session.
- `list` reads `git worktree list` and keeps the worktrees directly under `dir`, each with its branch and state
  (`clean`, `dirty` or `missing`).
- `status` (`slug`) reports ahead and behind the base, whether the task is clean, and the next step.
- `finish` (`slug`, optional `checked`) runs the lifecycle and stops at the first step that needs the agent, saying
  where to resume (call `finish` again):
  1. a merge or rebase in progress, or uncommitted changes: stop (commit with `git_commit`);
  2. behind the base: `from_base` when the commits are published, else a backup and `onto_base`; a conflict stops with
     the report;
  3. the checks: `git.finish.checks` runs through `bash` in the worktree (a failure stops); when it is empty, the agent
     runs the checks itself and passes `checked: true`;
  4. land: the user confirms; without a UI it stops;
  5. remove: the worktree is removed and the branch kept; a risky removal asks the user first.
- `remove` (`slug`) deletes the worktree and keeps its branch; it never pushes. When the worktree has uncommitted
  changes, or its branch has commits on no other branch or remote (or that cannot be determined), it asks the user
  first and refuses without a UI. It refuses to remove the worktree the session runs in. A missing worktree is pruned.

Events, for other extensions (`@devastion/tools/git-events`): `git:repo-changed` after each write tool, with the root,
the tool and the action; and `git:status` whenever the repository's status changes (branch, dirty, ahead, behind,
operation and, in a Task worktree, the task slug). `edit`, `write` and `bash` results invalidate the cached status.
The statusline shows the task's progress from `git:status` and falls back to its own tracker otherwise.

Plan mode allows the six read tools. The write tools carry their own confirmations, and they bypass the `bash` safety
gate on purpose; see [Safety gate](./safety-gate.md).

Options (`git`): `enabled` (default `true`), `maxOutputBytes` (default `20000`), `maxLines` (default `400`),
`commit.confirm` (`always` or `never`, default `always`), `rebase.backupRefs` (default `true`), `finish.checks`
(default empty), `worktree.enabled` (default `true`), `worktree.dir` (default `.worktrees`), `worktree.branchPrefix`
(default empty), `worktree.setup` (default empty). Project files can set none of `commit.confirm`, `finish.checks`
or `worktree.setup`.

## Settle checks

Not a tool: before the agent settles (`agent_before_settle`), a **Settle check** runs the diagnostics checkers on the
files `write`/`edit` changed since the user's last prompt. When they report errors (warnings do not count), the report
goes back to the model as a hidden `settle-check` message and the run continues; the user sees a one-line notice.
The checkers run outside the safety gate, so settle checks are skipped in a project Pi does not trust (see
[Project files and trust](#project-files-and-trust)).

- Checkers, commands, timeout and `maxItems` come from `diagnostics`, also when the `diagnostics` tool is disabled.
  With `lsp.enabled`, the language servers check the same files and their errors count too. An `incomplete` language
  server adds no errors; it is named in the report when other errors are sent back. With
  `settle_check.tests`, the tests related to those files run too (vitest and `vp test`; pytest is skipped, since it
  has no related-test selection), and failures count as errors. A project file can only turn `tests` off.
- At most `maxAttempts` settle checks with errors per prompt: after the last, the agent settles and the user is told
  how many errors remain. A new prompt starts the count again; continuations do not.
- An aborted run skips the settle check (Pi skips `agent_before_settle`). A checker that is not installed is reported
  once and skipped for the rest of the session; so is a language server that is not installed.
- Pi gives the hook no abort signal once the model has finished, so Esc during a settle check waits for the checkers,
  at most `diagnostics.timeoutSeconds` each.
- Subagents run the same binary, so their runs are settle-checked too, before they report back.
- Options: `enabled` (default `true`), `maxAttempts` (default 3), `tests` (default `false`).

<!--@include: ../.vitepress/options/tools.md-->
