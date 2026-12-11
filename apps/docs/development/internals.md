# Extension internals

Design notes for the first-party extensions under `packages/`. Each section says why the code is shaped the way it is,
so the source needs no comments for it. The user-facing behaviour is on each extension's page.

## Extension order

Pi runs every extension's handlers for an event in the order of `defaults.extensions` in `apps/agents/agent.config.ts`
(the generated manifest keeps that order), and within one extension in registration order. For `tool_call` the first
block wins; for `tool_result` each handler sees the previous one's changes. The order therefore matters in three places:

- `plan-mode` comes before `safety-gate`, so a command plan mode refuses is blocked before the gate asks the user about
  it.
- `redact` comes before `npm:context-mode`, so context-mode indexes and stores tool results already redacted.
- `system-prompt` comes after the extensions that edit the system prompt's sections, so its rule edits see theirs.

## Config

- **Layers.** `packages/config/src/extension.ts` is the only module that reads `extensions.json`. It merges four layers
  (default, bundled, user, project) and reloads them live. Every extension shares one store per process, so the files,
  the watchers and the warnings exist once.
- **Half-saved files.** The store keeps the last content of each file that parsed. A file caught mid-save keeps the
  previous options instead of resetting them.
- **Project layer.** Read only in a trusted project. An extension can pass `mergeProject` to rewrite that layer before it
  is merged (`defineExtensionConfig`). The safety gate, the tools, redact and telemetry use it to make their
  options tighten-only.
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
- **Rule ideas** follow [cc-safety-net](https://github.com/kenryu42/cc-safety-net) (MIT, © J Liew) and
  [pi-confirm-destructive](https://github.com/spences10/my-pi/tree/main/packages/pi-confirm-destructive) (MIT, © Scott
  Spence). No code is copied. Its git-aware deletes, `sed -i` and large-edit prompts are left out: the gate makes no git
  calls, and they would ask too often.
- **Limits.** No analysis of `python -c` or `node -e` code. The gate is a guard against mistakes, not a sandbox.
- **Package runners.** `program()` in `src/rules.ts` finds a project tool behind `npx`, `pnpm exec`, `vp exec` and
  similar, skipping only options and the runner's own step words, so `echo prisma migrate reset` stays allowed.
- **Tool names.** `destructive-tool-name` splits a tool name into words (on `_`, `-` and camelCase) before matching,
  so `mcp__ui__dropdown` is not `drop`. Tools the gate already reads (`commandTools`, `codeTools`, `pathTools`) or that
  the user configured (`tools`) skip it.

## Redact

- **`context_with_system`, not `context`.** It runs after every `context` handler, so it also sees messages other
  extensions add to the request. It returns nothing when no message changed and keeps unchanged messages by identity,
  so a clean request is sent exactly as Pi built it and its cached prefix stays valid.
- **Tree summaries** read Pi's local `entriesToSummarize` array, not the preparation object, so the handler replaces
  the array's elements in place. Compaction reads `preparation` after the hook; the same in-place replacement covers
  it.
- **`!` output** is redacted per complete line, so a token is never split across two chunks. A private key block is
  held until its `END` line. Pending text is flushed at 64 KiB and when the command ends.
- **Order.** Environment values are replaced first, longest first, so a value that contains another is masked whole.
- **No reversible placeholders.** oh-my-pi restores secrets in tool arguments; that needs hooks across Pi's core.
  One-way redaction plus the write-back block works from an extension.
- **Matcher event.** Redact sends `redact:matcher` on `pi.events` as `{ redact }` on `session_start` and on every option
  change, built from its configured patterns whether or not `enabled` is on. Telemetry keeps the latest one and falls
  back to `defaultRedact` (`@devastion/redact/matcher`) until it arrives.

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
  Inherited `TRACEPARENT` and `TRACESTATE` are always dropped, so a child joins only the trace of its own `subagent`
  call (see the tool span contract under Telemetry), never one the parent was started in.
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

## Vim

- **Flat text.** The engine works on the prompt as one string with a cursor offset, not on lines and columns, so word
  motions, text objects and operators share one range model. `src/editor.ts` converts to and from Pi's line and column
  state on every key.
- **Own undo stack.** Normal-mode `u` and `Ctrl+R` use snapshots kept by the engine: one Normal change, or one whole
  Insert session, is one entry. Pi's per-word undo cannot give that. Each write back with `setText` also adds an entry to Pi's own stack, so `Ctrl+-` in
  Insert steps back through Vim edits too; the two stacks are independent.
- **Repeating inserts.** Insert mode is Pi's own editor, so the engine never sees the typed keys. `.` replays the
  command's keys, then inserts the net text that appeared between entering and leaving Insert.
- **Pi's keys.** An app shortcut, an extension shortcut or `Ctrl+D` on an empty prompt goes to Pi in every mode. Pi's
  text-editing keys do not, since in Normal mode they would edit text.
- **Visual highlight.** The editor replaces `layoutText()` on its instance and wraps the selected part of each layout line in
  the theme's `selectedBg`, moving Pi's cursor position past the added escape codes. If the layout cannot be matched to
  the logical lines (for example around large-paste markers) the highlight is skipped.
- **Submit.** After `Enter` in Normal mode the editor returns to Insert and drops the Vim undo history, since the
  prompt is empty.
- **Editor internals.** The editor's `state` and `layoutText()` are `private` in pi-tui's type declarations only; the
  compiled JavaScript reads both through `this`. A subclass cannot redeclare a private member, so `src/editor.ts`
  reaches them through a type guard (`internals()`, which throws if pi-tui renames them) and assigns its own
  `layoutText` to the instance in the constructor. On a Pi upgrade, check that `state` still holds `lines`,
  `cursorLine` and `cursorCol` and that `layoutText()` still returns the lines `render()` draws.

## Statusline

- **No `~`.** Pi's footer shortens the home directory to `~`, but extensions may not read the home directory
  (`paths/no-home-dir`). The repo root from `git rev-parse --show-toplevel` gives a short, stable name instead.
- **Active branch only.** Pi's footer sums every entry in the session file, so tokens spent on a branch the user left
  with `/tree` keep counting. The statusline sums `getBranch()`, which is what the current conversation cost. Entries
  are append-only with unique ids, so the total is cached until the leaf id changes.
- **Git.** Each read runs `rev-parse` and `status` through `pi.exec` with `--no-optional-locks` and fsmonitor off, so
  the statusline never takes the index lock from a concurrent `git` command or starts a monitor daemon. `RepoTracker`
  queues one follow-up read when a request arrives mid-read, so bursts of tool results cost one `git status`.
- **Extension statuses keep their colours.** Only line breaks, tabs and repeated spaces are collapsed, as in Pi's
  footer; the text an extension styled with `statusText` shows as it set it.

## Agent state, tmux and Hammerspoon

- **One rule set** (`packages/ui/src/agent-state.ts`). Both extensions derive the Agent state through
  `watchAgentState`, so the tmux status line and the menu bar never disagree. `nextAgentState` is a pure step, tested
  apart from Pi.
- **An interrupted run is idle.** Only a completed run shows _done_, so a checkmark always means finished work.
- **Interactive only.** A Subagent inherits `$TMUX_PANE` and would overwrite its parent's state; print, JSON and RPC
  runs report nothing.
- **`blocked` in tmux** (`packages/tmux/src/commands.ts`). Status formats already in use match `blocked`, while the
  glossary calls the state _waiting_, so the mapping lives in one table.
- **Synchronous tmux.** Each change runs `tmux` with `execFileSync` (a few milliseconds), so writes land in order and
  the final unset finishes before Pi exits.
- **One `hs2` at a time** (`packages/hammerspoon/src/index.ts`). A promise queue keeps the Spoon's view in order; the
  final `ended` is synchronous, since Pi may exit before an asynchronous child starts.
- **The payload is JSON in a script.** `hs2` runs JavaScript, and JSON is a valid JavaScript literal, so no path
  (quotes, backslashes, line breaks) can break out of it; the unit test runs the script in `node:vm` to prove it.
- **Heartbeat.** The Spoon keeps agents only in memory and drops one unheard for 30 minutes (a crashed Pi). A working or
  waiting agent re-sends every 5 minutes, which also rebuilds the list after a Hammerspoon reload; _done_ and _idle_
  agents age out.
- **Absolute paths for the Spoon.** `hs.task` needs a full executable path and does not see the shell's `PATH`, so the
  payload carries tmux's path and the socket from `$TMUX`.
- **The Spoon is TypeScript, its output committed.** Hammerspoon loads only `init.js`, and `init.js` loads from the
  working tree, so it must exist straight after a clone. The beta.8 `hammerspoon.d.ts` is vendored, so type checks pass
  without the app; it has no `HSSpoons`, so `init.d.ts` has no `declare global` block yet.
- **Paste, not an inbox.** Text sent from the Spoon (selection, clipboard, screen text) is pasted into the agent's input
  (tmux `paste-buffer -p`, else ⌘V with the clipboard restored), so it needs no reader in the extension and the user sees
  it before sending. It is refused while the agent works or waits, since a paste then lands in a dialog or a running turn.
- **Windows are found by title.** Pi titles its terminal `<APP_TITLE> - [<session name> - ]<folder>`, so the Spoon
  matches the folder at the end of the title; no tag has to be injected into the title. `APP_TITLE` is not exported by
  Pi, so the payload cannot carry it, and two apps in one folder in one terminal are not told apart.
- **Awake is idle sleep only** (`hs.power.preventSleep("systemIdle")`). A long run survives, and the display still
  sleeps and locks; the 120-minute cap bounds a forgotten agent.

## Terminal tool

- **A tool, not a skill.** The skill it replaced had the model repeat a socket path in every `bash` call and clean up
  by hand. The tool keeps the sessions, polls the screen in-process and kills its server on shutdown.
- **`-L`, not `-S`** (`packages/tmux/src/terminal/args.ts`). A named socket lives in tmux's own directory, so no path
  is built: the extension may not read `os`/`tmpdir` (`paths/no-home-dir`), and macOS caps socket paths at 104 bytes.
  The name holds the pid, so a Subagent, a separate process, gets its own server.
- **`-f /dev/null`.** The user's `tmux.conf` could change the shell, the base index or the key table; the private
  server starts from tmux's defaults so captures and key names behave the same everywhere.
- **`-u`.** Without a UTF-8 locale (a clean environment, or `LANG` unset) tmux replaces tabs in format output with `_`
  and escapes non-ASCII screen text; `-u` keeps `list-sessions` fields and captured screens intact.
- **`=<id>:` targets.** tmux falls back to a prefix match for an unknown name, so `py-1` could hit `py-10`; the `=`
  prefix makes it exact, and the manager also refuses ids it did not start.
- **`remain-on-exit` in the same command list as `new-session`.** tmux runs the list before it handles the child's
  exit, so even a program that exits at once keeps its last screen for `read`.
- **Registered only when `tmux -V` succeeds**, so a host without tmux never sees a tool that always fails.
- **Shutdown is synchronous.** `kill-server` runs with `execFileSync` on `session_shutdown` and on process `exit`,
  since Pi may exit before an asynchronous child starts. It runs whenever a session was started, not only when the
  manager still knows one, so a session it lost track of cannot keep the server alive.
- **The socket file is removed by path.** tmux leaves it behind after `kill-server`, one per agent process. Its
  directory depends on `TMUX_TMPDIR`, `TMPDIR` and the tmux build, so `new-session -P -F '#{socket_path}'` asks tmux
  for the path instead of building it.
- **One `input` field for the program and the typed text**, so one `commandTools` entry gates both.

## Question

- **Dialogs.** The question works through the dialogs that Pi's `ctx.ui` provides, which also work over RPC.
- **Without a UI** (print and JSON mode), the model is told to proceed on its best assumption.
- **Duplicate choices** would share one menu label, so the question drops repeated options and keeps the first.

## Side questions (btw)

- **Text transcript** (`btw/src/thread.ts`). The main conversation reaches the side call as text: tool calls and results
  are written out as lines, each result capped at 2,000 characters, and the oldest turns are dropped beyond a 120,000-character
  budget. Providers such as Anthropic reject tool-call history in a request that declares no tools, so the side call
  sends no tool blocks.
- **No tools.** The side call declares no tools, so it cannot change a file and the safety gate has no call to check.
- **Thread from the branch** (`thread.ts`, `index.ts`). The thread is the `btw-entry` entries after the last `btw-reset` on
  the current branch, so `/tree`, `/fork` and resume follow it. Nothing is written after a session shutdown.

## Plan, todo and the widget

- **Plan approval.** `plan-mode` emits `plan:approved` with `{ steps: string[] }`. The todo extension replaces its open
  items with the plan's steps.
- **Todo state** (`todo/src/index.ts`, `state.ts`). Lives in the session as tool result details and `todo-state` entries,
  so it survives `/reload` and resume and follows branches.
- **Widget context.** The todo extension keeps the running session's context only between start and shutdown, for the
  widget when a plan is approved.

## SSH

- **Tools registered at load, routed per call** (`ssh/src/index.ts`). Flags are read only at `session_start`, after the
  tools are registered, so `read`, `write`, `edit` and `bash` are always replaced by definitions that build Pi's own
  tool per call: with the remote operations while `--ssh` is active, else the local tool for `ctx.cwd`. Pi's renderers
  and truncation stay.
- **No remote `grep`, `find` or `ls`.** Pi's `grep` always runs the local `rg`, and those three are off by default;
  `bash` on the host covers them, so they are blocked like every other local tool instead of reimplemented.
- **An allowlist, not a blocklist** (`localTools`). Any tool not named runs locally, so a new extension's tool is
  blocked under `--ssh` until it is known to be safe there.
- **Writes go through stdin** (`cat > path`), not a base64 argument, so file size is not bound by the command line.
  Paths are single-quoted for the remote shell.

## Telemetry

- **Spans end, then are written** (`src/recorder.ts`). A span goes to the sinks when it ends, so a record is complete
  and never rewritten. The cost: a crashed session has no `session` line. The `/telemetry` totals are counted from the
  same closed spans, in one place.
- **Synchronous file writes** (`src/files.ts`). A few lines per turn, appended with `appendFileSync`, so a span is on
  disk when its event returns and the order of lines is the order of events.
- **Model call timing.** A turn holds one model response, so the `chat` span starts at the turn's start: it includes
  the request's latency, which `message_start` (the first streamed token) would miss.
- **Token counts.** Pi's `input` excludes cache tokens; the GenAI conventions' `gen_ai.usage.input_tokens` includes
  them, so the recorder adds `cacheRead` and `cacheWrite` to it.
- **OTLP without the SDK** (`src/otlp.ts`). OTLP/JSON over `fetch` is stable and fits one small module; the
  OpenTelemetry SDK would be several runtime dependencies. Whole numbers encode as `intValue`, except keys that are
  fractional by nature (`DOUBLE_KEYS`), so a backend sees one type per attribute.
- **Never blocks.** Export is batched, bounded and retried once; failures are reported once per session. The shutdown
  flush is capped, so quitting never waits on a dead collector.
- **Destination is user-only** (`src/merge.ts`). A project file choosing the endpoint or headers would receive the
  user's session metadata, so the project layer can only turn recording or export off.
- **Options at session start.** Read once per session, so one session never switches files or collectors halfway.
- **Tool span contract** (`telemetry/src/index.ts`, `subagents/src/trace-context.ts`). Opening an `execute_tool` span
  emits `telemetry:tool-span` on `pi.events` with `{ toolCallId: string, traceparent: string }`, `traceparent` being
  `00-<trace id>-<tool span id>-01`. It fires for every tool, so telemetry knows nothing about subagents. `subagents`
  keeps the latest value per `toolCallId` until that call's `tool_execution_end` and sets it as the child's
  `TRACEPARENT`. The channel name and payload are the whole interface: neither package imports the other, each defines
  the name as a constant, and each works without the other.
- **Inbound trace context** (`src/traceparent.ts`). `TRACEPARENT` is read once at `session_start`; a valid value sets
  the session's trace id and the `session` span's parent, anything else starts a new trace. `TRACESTATE` is neither read
  nor written.
- **Turn-held spans** (`src/recorder.ts`). `chat` and top-level `execute_tool` spans wait for `turn_end`, which names
  the transcript entries of the turn's message and tool results, so each span gets `pi.session.entry_id`. A run that
  ends without `turn_end` writes its held spans without ids. Metrics take each span at close (`onClose`), so they never
  wait for a turn.
- **Input as a delta** (`src/content.ts`). `InputTracker` compares the `context` messages with the previous call's:
  a shorter list, a message at the previous call's boundary that differs, or a reset (compaction, tree change) starts a
  `full` record. The conventions repeat the whole history on each
  call, which grows quadratically over a session; the delta keeps volume linear, and the events can be replayed.
- **Redact matcher reaches telemetry by event.** The config library keeps one entry per extension name, so telemetry
  cannot read redact's options. Redact emits `redact:matcher` on `pi.events` at session start and on each change, and
  telemetry redacts captured content with that matcher, falling back to the built-ins and environment secrets.
- **Metrics are delta, per session** (`src/metrics.ts`). Each session is a short process that starts its series from
  zero; cumulative temporality would need state across sessions. `service.instance.id` keeps parallel sessions' points
  apart, since two delta points with the same series and time range would otherwise be merged.
- **One exporter shape for every signal.** `OtlpExporter` batches and retries whatever `encode` returns; traces, logs
  and metrics differ only in their encoder and path (`signalUrl`).

## Checkpoint

- **Git outside `pi.exec`** (`checkpoint/src/git.ts`). Snapshots need `GIT_INDEX_FILE`, which `pi.exec` cannot set. So
  the module runs `git` with `execFile`, and its temporary index lives in the git directory, not `os.tmpdir()`: the
  packages may not import `node:os`, and the file is removed in a `finally`.
- **Restore point is the leaf at turn start.** Pi emits `turn_start` before it persists the user's message, so the
  checkpoint is keyed by the parent of that message. `/fork` before the message then lands on that entry and finds the
  snapshot taken before the turn.
- **Offer before the fork.** `session_before_fork` runs on the old extension instance before Pi replaces it, so the
  offer uses the session the user is leaving. The restore therefore happens before the fork completes; a later handler
  that cancels the fork does not undo it.
- **Reused commits keep their date.** An unchanged tree reuses the previous commit, so a turn adds no ref. Pruning goes by
  commit date, so a reused commit can be pruned after `retentionDays` while a newer entry still points at it.

## Resources

- **Load order** (`src/index.ts`). Pi appends the bundled paths after the user's and the project's, so a skill or prompt
  template with the same name there wins.

## Goal

A goal continues at `agent_before_settle`, not at `agent_settled`. The boundary runs before Pi settles the run, so the
continuation is one more request in the same run: notifications, tmux and Hammerspoon see one finished run, and the
Agent state is right throughout. Returning `continue: true` from `agent_settled` would re-prompt after the run has
already reported itself idle, and `agent_settled` is notification-only. The boundary also sees `pendingMessages`, so a
message the user typed during the run is not stacked under a continuation.

Plan mode pauses a goal without the goal knowing about plan mode: plan mode narrows the active tools, and the goal
continues only while `goal_complete` is among them. Leaving plan mode restores the tools, and the goal continues on the
next finished run.
