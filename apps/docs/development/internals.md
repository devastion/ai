# Extension internals

Design notes for the first-party extensions under `packages/`. Each section says why the code is shaped the way it is,
so the source needs no comments for it. The user-facing behaviour is on each extension's page.

## Config

- **Layers.** `packages/config/src/extension.ts` is the only module that reads `extensions.json`. It merges four layers
  (default, bundled, user, project) and reloads them live. Every extension shares one store per process, so the files,
  the watchers and the warnings exist once.
- **Half-saved files.** The store keeps the last content of each file that parsed. A file caught mid-save keeps the
  previous options instead of resetting them.
- **Project layer.** Read only in a trusted project. An extension can pass `mergeProject` to rewrite that layer before it
  is merged (`defineExtensionConfig`). The safety gate and the tools use it to make their options tighten-only.
- **JSON errors.** Bun's `JSON.parse` message has no position (`JSON Parse error: Expected '}'`), so the warning would
  not say where to look. `packages/config/src/json-error.ts` scans the text itself to find the first error. Lines and
  columns are 1-based.
- **Type-only options.** `packages/config/src/types.ts` declares an empty `ExtensionConfigs` interface. Each extension
  fills its own entry through module augmentation from its `src/config.ts`, so `defineConfig` rejects unknown extension
  names and wrong option types. The empty object type needs one lint directive, which the file keeps.

## Safety gate

- **Shell reader** (`src/shell.ts`). Splits a command line into simple commands: argv after quote removal, redirections,
  and the pipeline neighbour. It recurses into command substitutions, `bash -c`, `eval`, heredocs fed to a shell,
  `find -exec`, and wrappers such as `sudo`, `env`, `xargs` and `timeout`. It does not expand variables or globs, so
  rules see the words as the model wrote them. An unbalanced quote is read to the end of the input.
- **Nesting limit.** Commands nested deeper than the reader follows are reported by `nesting-too-deep` (ask), so they
  are never silently allowed.
- **Operator order.** Operators are matched longest first, so `&&` wins over `&` and `>>` over `>`.
- **Reserved words.** A word such as `then`, `do`, `{` or `!` can start a command without being its name, as in
  `then rm -rf x` or `! git push -f`. The reader skips these before it reads the command name.
- **Glob matching** (`src/glob.ts`). Without dependencies. `**` spans directories; `*` and `?` stay within one segment.
  A pattern without `/` matches the file name at any depth. A pattern starting with `/` matches the absolute path. Any
  other pattern matches the path relative to the working directory, or anywhere when it starts with `**/`.
- **Invalid patterns** restrict every command, so a typo never loosens the gate.
- **Tighten-only project layer** (`src/merge.ts`). A project file may add rules and make actions stricter. It may not
  turn the gate off, disable a rule, or relax an action. Arrays replace in the deep merge, so the project's rules replace
  the lower layers' list. The schema still validates them.
- **Rule ideas** follow [cc-safety-net](https://github.com/kenryu42/cc-safety-net) (MIT, © J Liew). No code is copied.
- **Limits.** No analysis of `python -c` or `node -e` code. The gate is a guard against mistakes, not a sandbox.

## Plan mode

- **Command allowlist** (`src/commands.ts`). Conservative on purpose. A command is allowed only when it reads with
  certainty. Substitutions, redirects to files, interpreters, and flags that write or execute are refused. Some
  commands write a file through an option that looks like a read (`uniq input output` writes `output`), so their
  write flags are listed separately per command.
- **Flag matching.** A long flag matches alone or as `--name=value`. A short flag matches anywhere in a group of short
  flags, or with an attached value (`-uo`, `-oout.txt`). A value that merely contains the flag's letter counts as the
  flag, so the match errs toward refusing.
- **Plan steps** (`src/steps.ts`). The numbered list under the last `Plan:` header of an assistant message.
- **Independent of the safety gate.** Plan mode only limits which tools are active. The safety gate still checks every
  call.

## Subagents

- **Forbidden tools** (`src/child-tools.ts`). A Subagent never gets the tools that start more Subagents, because that
  would fan out without bound. It never gets the question tool either, because nobody is there to answer it.
- **MCP support.** A Subagent keeps Pi's MCP support only when its tool set can reach MCP tools: `tool_search`, or a
  direct `mcp__` name.
- **Explicit allowlist** (`src/run.ts`). The child gets an explicit tool list. The child is never trusted to filter its
  own tools.
- **Environment** (`src/spawn.ts`). The child gets the parent's environment without the `PI_*` variables, which change
  what a run loads and where it writes. The variable that `--agent-dir` sets stays, when the Agent is named `pi`.
- **Definitions** (`src/definitions.ts`). Markdown files with frontmatter (`name`, `description`, `tools`, `model`), and
  the body is the system prompt. Lookup order, lowest first: bundled, the user's `subagents/` directory, then a trusted
  project's `subagents/` directory. A later definition with the same name replaces an earlier one.
- **Bundled definitions** are imported with `with { type: 'file' }`. The compiled binary embeds each file, and the import
  becomes a path that `fs` can read. The build does not copy files that are read next to the source (`src/md.d.ts`).
- **Frontmatter types.** `parseFrontmatter` needs an implicit index signature, so the definition is a type alias, not an
  interface.
- **Models** (`src/models.ts`). A definition names `fast` or `strong`, or a literal `provider/model`. The user maps the
  aliases in the extension's options. With no model or an unmapped alias, the run uses the session's model. With no
  `--model` flag at all, the child uses its own default.
- **Results** (`src/result.ts`). One text item per run, labelled by definition and task. Output is bounded with an
  explicit marker that says how much was kept. A cut inside a multi-byte character would end in U+FFFD, so the cut drops
  that character.
- **Event reading** (`src/events.ts`). Only two events of the child's JSON-mode stdout are read: a tool starting (for
  progress) and a finished assistant message (result, usage and stop reason). Other events are ignored.
- **Pool** (`src/run.ts`). At most `maxParallel` children run at once. Starting the process is behind a `Spawner`, so
  tests can use a fake.

## Tools

- **Process groups** (`packages/tools/src/exec.ts`, `process/manager.ts`, `diagnostics/run.ts`). Every command runs in its
  own process group, so a timeout or cancel also stops what wrappers such as `uv run` started. The kill does not wait for
  the child's exit: a grandchild may still hold the output pipes open. A group that has already exited between the check
  and the kill is not an error.
- **Background processes** (`process/manager.ts`). Started through the shell, like bash. Stopping or ending the session
  kills what they started. Output goes to a ring buffer and a bounded log file.
- **Ring buffer** (`process/ring-buffer.ts`). The newest lines only, with absolute line numbers. A reader asks for
  everything since its last read and is told how many lines were dropped in between. Lines are cut at 2000 characters.
- **Diagnostics targets** (`diagnostics/targets.ts`). The model's paths, else the files `write` and `edit` changed in
  this session plus the files git reports as changed. Renames and copies count by their source path too.
- **Checkers** (`diagnostics/checkers.ts`). `tsc` checks the whole project, so its output is filtered to the targets
  instead of receiving them as arguments.
- **Parsers** (`diagnostics/parse.ts`, `run-tests/parse.ts`). A checker that crashed prints text, not JSON, so the
  caller reports its raw output. Unparseable input yields no diagnostics, never an exception.
- **Test runners** (`run-tests/runners.ts`). Model input only becomes argv elements, never shell text. Vite+ (`vp`) wraps
  vitest, so it is detected first. A `-p` or `./-p` file argument would reach the runner as an option, so arguments that
  look like options are guarded.
- **Test runner output** (`run-tests/parse.ts`). The runners colour messages when they think a terminal is attached. The
  ANSI escape sequences are removed, and the message is cut before the first stack frame.
- **Test report fixtures** (`packages/tools/tests/run-tests.test.ts`). Recorded from vitest 5 and pytest 9 output, with
  stack frames trimmed.
- **Outline runtimes** (`outline/runtime.ts`). TS and JS are outlined by the project's own `typescript`, run under the
  project's own node from a `node_modules` directory at or above the working directory. Python is outlined by `ast`
  under `uv run python` in a uv project. The tool is registered only when a runtime exists.
- **Outline scripts** (`outline/scripts.ts`). Source text that the extension writes into its data directory. `typescript`
  is not compiled into the agent (9 MB). The scripts print the JSON shape that `outline/parse.ts` reads.
- **Touched files** (`touched.ts`). The files `write` and `edit` changed in the current branch of the session. They live
  in the session, so they survive `/reload` and resume.
- **Tighten-only options** (`src/index.ts`). A project file cannot set `commands` of a tool that runs checkers or test
  runners, because they run outside the safety gate.

## Notify

- **Escape sequences** (`src/osc.ts`). OSC 777 notifications and focus reporting (DECSET 1004). Control characters and
  `;` would end the sequence early or split its fields, so they become spaces. The body is cut to 200 characters.
- **Interactive only.** Print, JSON and RPC mode keep stdout clean, so nothing is written there.
- **Waiting** is announced by other extensions with the `user:blocked` event.
- **Cosmetic.** A failed notification never affects the session.
- **tmux passthrough.** tmux 3.8 drops a bare OSC 777 instead of forwarding it, so inside tmux the sequence goes out in
  a DCS passthrough (`ESC Ptmux;` … `ESC \`, inner escapes doubled), which tmux forwards when `allow-passthrough` is on.

## Question

- **Dialogs.** The question works through the dialogs that Pi's `ctx.ui` provides, which also work over RPC.
- **Without a UI** (print and JSON mode), the model is told to proceed on its best assumption.
- **Duplicate choices** would share one menu label, so the question drops repeated options and keeps the first.

## Plan, todo and the widget

- **Plan approval.** `plan-mode` emits `plan:approved` with `{ steps: string[] }`. The todo extension replaces its open
  items with the plan's steps.
- **Todo state** (`todo/src/index.ts`, `state.ts`). Lives in the session as tool result details and `todo-state` entries,
  so it survives `/reload` and resume and follows branches.
- **Widget context.** The todo extension keeps the running session's context only between start and shutdown, for the
  widget when a plan is approved.

## Resources

- **Load order** (`src/index.ts`). Pi appends the bundled paths after the user's and the project's, so a skill or prompt
  template with the same name there wins.
