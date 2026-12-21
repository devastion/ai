# Extensions

`apps/pi/extensions/` holds global Pi extensions. Pi loads them on every
session, whatever domains are enabled. Domain extensions live in
`domains/<name>/extensions/` and are covered in the
[domain catalog](./catalog.md).

Each file is linked into `~/.config/pi/agent/extensions/` by
`apps/pi/scripts/link.ts`,
so edits take effect after `/reload`. Helpers they share are in
[Helpers (`lib/`)](./lib.md).

Line references are to the source files and may drift.

## Commands at a glance

| Command                                                                        | Extension          | Purpose                                                    |
| ------------------------------------------------------------------------------ | ------------------ | ---------------------------------------------------------- |
| `/vim`                                                                         | `editor/`          | Open the transcript reader                                 |
| `/btw <question>`                                                              | `btw.ts`           | Ask a side question without changing the session           |
| `/context`                                                                     | `context.ts`       | Inspect context usage and stored overflow                  |
| `/profile [name]`                                                              | `permissions.ts`   | List or set the permission profile                         |
| `/safety [status\|ask\|all [15m\|1h\|turn]]`                                   | `permissions.ts`   | View or change approvals and the Bash sandbox              |
| `/yolo`                                                                        | `permissions.ts`   | Choose an approval level and duration                      |
| `/stats`                                                                       | `analytics.ts`     | Local run history and cost                                 |
| `/ui-preview`                                                                  | `ui-preview.ts`    | Browse the shared TUI components and their states          |
| `/router [status\|openai\|anthropic\|thinking LEVEL\|reset]`                   | `router.ts`        | Inspect/set provider, session state, and thinking override |
| `/feature [idea\|list\|resume\|implement\|archive\|delete] [#N]`, `ctrl+alt+p` | `feature.ts`       | Idea → specs → plan → implement → verify, stored in SQLite |
| `/runs`                                                                        | `runs.ts`          | Timeline of the current session's operations               |
| `/notifications [clear]`                                                       | `notifications.ts` | Browse or clear recent notifications                       |
| `/palette`, `/commands`                                                        | `commands.ts`      | Command palette and command listing                        |
| `/doctor [skills\|budget]`                                                     | `doctor.ts`        | Check the installed setup against the checkout             |
| `/packages [global\|name]`                                                     | `packages.ts`      | Show configured domains                                    |
| `/skill [find\|add\|list\|remove\|update]`                                     | `skill.ts`         | Find and install skills.sh skills into `.pi/skills`        |
| `/stash [pop]`                                                                 | `stash.ts`         | List or restore stashed prompt drafts                      |
| `/sandbox [status\|doctor\|mode]`                                              | `sandbox/`         | Show or change the sandbox mode                            |

Prompts from enabled domains also become commands. See [Playbooks](#playbook).

## Shortcuts

| Key           | Action                                 | Source           |
| ------------- | -------------------------------------- | ---------------- |
| `alt+p`       | Cycle the permission profile           | `permissions.ts` |
| `alt+shift+b` | Expand the latest `/btw` answer        | `btw.ts`         |
| `alt+shift+c` | Open the command palette               | `commands.ts`    |
| `alt+s`       | Stash the draft, or swap with the last | `stash.ts`       |

## Flags

| Flag                        | Extension  | Purpose                                   |
| --------------------------- | ---------- | ----------------------------------------- |
| `--sandbox <mode>`          | `sandbox/` | Sandbox mode. Default `off`.              |
| `--ssh [user@]host[:/path]` | `ssh.ts`   | Run file tools and shell on a remote host |

## Tools

| Tool                                     | Extension     | Notes                                           |
| ---------------------------------------- | ------------- | ----------------------------------------------- |
| `ask`                                    | `ask.ts`      | Asks the user one or up to five questions       |
| `subagent`                               | `subagents/`  | Runs bundled or project subagents               |
| `git_history`                            | `subagents/`  | Child-only. Added to agents that list it        |
| `prompt_stash`                           | `stash.ts`    | Save, list, restore and delete drafts           |
| `context_search`, `context_get`          | `context.ts`  | Read stored overflow output                     |
| `refactor_plan`, `refactor_apply`        | `refactor.ts` | Identifier rename with preview and confirmation |
| `bash`, `read`, `write`, `edit` (remote) | `ssh.ts`      | Replacements used with `--ssh`                  |
| `bash` (sandboxed)                       | `sandbox/`    | Replacement used by the sandbox                 |

Remote and sandbox replacements are registered inactive (`defaultActive: false`)
and switched on by their extension.

---

## Safety

### `permissions.ts`

Approvals for tool calls and `!` shell commands, with tool visibility profiles and a
YOLO mode.

- **Profiles.** `/profile` lists tool visibility profiles and sets one. They filter model-visible tools and skills; they are not authorization. `alt+p` cycles them. The
  current profile is read from the latest `package-profile` entry on the
  session branch. The default is `full`.
- **Safety menu.** `/safety` shows the effective sandbox, approval level, expiry and project trust. In a UI it opens a menu with **Ask**, **Approve all** and **Custom**. `/safety all 1h` skips eligible local prompts for an hour and keeps the current Bash sandbox; `/safety ask` returns to prompting. Hard denials apply at every level, and YOLO is unavailable over SSH. `/safety` also lists active tools that have no approval rule and rely on their own confirmation.
- **Approval previews.** A prompt for an `edit` or `write` shows a redacted diff or the new content, capped at 16,000 characters.
- **Subagents.** A subagent inherits an active `edits`, `sandbox` or `all` grant (`full` becomes `all`) through an internal `--approvals level@deadline` flag. It ends at the parent's expiry or after the 10-minute run limit, whichever is first. Review agents and SSH runs never inherit.
- **YOLO.** Bare `/yolo` opens the same menu. `/yolo toggle` switches between off and sandbox mode; `/yolo edits`, `/yolo sandbox`, `/yolo all` and `/yolo full` select progressively broader local permissions. `sandbox` needs an active Bash sandbox and enables `workspace` if it was off. `full` disables the sandbox. Both restore the previous sandbox when the grant ends. Add a duration from `1s` to `24h`, or `turn`; the default lasts for the session. A grant also ends if the sandbox is changed by hand so that it no longer matches. `/yolo pause 5m` suspends approvals without moving the deadline, and `/yolo resume` restores them. `/yolo on|off` and `/yolo all on|off` remain compatibility spellings.
- **Local shell blocked without a sandbox.** If the sandbox extension is not
  loaded, local `bash` and `powershell` calls and `!` commands are denied.
- Local model Bash and `!` commands are checked with Pi's configured `shellCommandPrefix`. SSH model Bash does not add that prefix. Approval previews escape control characters.
- Other extensions read the effective mode through the `yoloQuery` event.

### `sandbox/`

Local Bash runs without OS sandboxing by default. Use `/safety` for a combined view of sandbox, approvals, trust, and profile; use `/sandbox workspace` to enable filesystem isolation.

- **Modes:** `workspace`, `readonly`, `strict` and `off` (default). Pass one
  with `--sandbox`, or change it with `/sandbox <mode>`.
- **Backend:** `sandbox-exec` on macOS, `bwrap` (bubblewrap) on Linux. An unavailable backend in an isolated mode blocks execution instead of falling back to `off`.
  `/sandbox doctor` runs a short check: home is readable and the temp directory
  is writable.
- **Isolated modes:** `workspace` permits project writes except protected paths. `readonly` mounts the project read-only. `strict` narrows executable access and protects the Pi application from writes. In these modes the home and temp directories are fresh for each
  command. `XDG_CACHE_HOME` points into the sandbox. Network access is denied.
- **Executables:** only `/nix/store` bin directories, `/usr/bin` and `/bin` are
  on `PATH`. In `strict` mode the user `PATH` is not used when `/bin/bash`
  exists.
- **Changing mode** requires a UI and an idle agent.
- **`powershell`** is blocked unless the mode is `off`.
- **`off`** shows an actionable unsandboxed warning. There is no OS-level filesystem, network or environment isolation. Permission checks and output masking still apply.

| Control                                     | Effect                                                 | Scope                                     |
| ------------------------------------------- | ------------------------------------------------------ | ----------------------------------------- |
| Sandbox `workspace` / `readonly` / `strict` | OS-level filesystem and network isolation              | Local Bash; see mode descriptions above   |
| Sandbox `off`                               | No OS-level isolation                                  | Local Bash; permission checks still apply |
| YOLO `edits`                                | Skips eligible workspace edit prompts                  | Local operations; hard denials remain     |
| YOLO `all` (Approve all)                    | Skips eligible local prompts; sandbox unchanged        | Local operations; hard denials remain     |
| YOLO `sandbox`                              | Skips eligible local prompts with sandbox enabled      | Local operations; hard denials remain     |
| YOLO `full`                                 | Skips eligible local prompts and disables Bash sandbox | Local operations; hard denials remain     |
| `/profile`                                  | Filters model-visible tools and skills                 | Next prompt; not authorization            |

- The mode survives `/reload`.

### `secretify.ts`

Masks recognized credential patterns in input, messages, tool results, provider requests and compaction summaries. Pattern matching cannot detect every secret.

- Tool calls with sensitive or masked arguments are blocked rather than executing altered input.
- `grep` masks lines from private paths and drops the unfiltered text from truncation metadata.

Masking is implemented in `lib/secrets.ts` and `lib/path.ts`.

### `ssh.ts`

Routes file tools and shell commands to a remote host over `ssh`.

- Enable with `--ssh [user@]host[:/absolute/path]`.
- Remote writes go to a temporary file next to the target and are capped at
  32 MiB. Edits verify the read snapshot. Writes capture a digest or absence after authorization, before entering the write queue. Both use `sha256sum` or `shasum` for existing files and hold a `<target>.pi-write-lock` directory across verification and replacement. This only serializes cooperating writers. Check for an active upload before clearing an interrupted writer's lock.
- Symlink parents are rejected by a guard in the remote shell.
- Remote timeouts use `timeout` or `gtimeout`.
- Remote output is masked with the session mask.
- Adds an `ssh_workspace` section to the system prompt.

---

## Work and state

### `subagents/`

Delegates work to subagent definitions. Details are in [Subagents](#subagents).

### `playbook.ts` {#playbook}

Templates with `subagents` frontmatter, such as `/challenge`, dispatch directly and display results without another parent turn. `/review`, `/audit`, `/blast-radius`, `/repro` and `/no-comments` stay in the parent session so it can resolve scope, coordinate agents or request approval.

- `$ARGUMENTS` and `$@` are replaced with the command input.
- Requires TUI or RPC.
- Runs the prompt through the subagent runner. `Esc` cancels the review.
- The `verify` and `challenge` prompts are read-only.

### `feature.ts`

`/feature <idea>` or `ctrl+alt+p` starts a feature. Each feature moves through stages, and every accepted reply is stored as a versioned artifact in `features.sqlite` under `$XDG_DATA_HOME/pi` (default `~/.local/share/pi`). Requires TUI or RPC.

- Stages: idea → specs → spec review → proposal → plan → implement → verify → follow-ups → done. Planning stages run read-only; the strong model writes the artifacts and a read-only critic, architect, verifier or reviewer adds background where the stage calls for it.
- The plan is written to be executed by a smaller model: context, conventions, numbered steps, and per-step files, exact edits, checks and rollback. Implementation runs on the cheap model with full tools and reports `[ACTIVE:n]`, `[DONE:n]`, `[BLOCKED:n]` and `[SKIPPED:n]` markers, which are stored per step.
- `Implement in fresh session` hands the feature to a new session, which resumes it from the database. A blocked step can be revised by the strong model or skipped.
- Verify accepts the verdict or adds fix steps back to implementation. Follow-ups from the proposal can be started as new features; OpenSpec archive runs only when you choose it.
- Subcommands: `list` (with archived features and costs by stage), `resume [#N]`, `implement [#N]`, `archive [#N]`, `delete [#N]`. Delete asks first and refuses while the feature's session is running.
- In a project that already has an OpenSpec root, specs use the OpenSpec delta format and accepted artifacts are mirrored one way into `openspec/changes/<name>`. The store stays the source of truth.
- Cost by stage sums model and subagent spend from the telemetry store for each stage's time window; it shows `cost n/a` when telemetry is disabled.
- The footer shows the bound feature's stage or step progress, or the number of open features in this project.

### `refactor.ts`

Identifier rename across one file.

- `refactor_plan` takes `path`, `from` and `to`. It replaces whole-word literal
  matches in a public `.ts`, `.tsx`, `.js`, `.jsx`, `.mts` or `.cts` file inside
  the workspace and returns up to 30 lines of preview. Plans live in memory and
  expire after five minutes. Only the eight most recent plans are retained.
- Call `refactor_apply` with `planId` to review the full patch. Each attempt consumes the plan, even if cancelled. Both tools require a trusted local project, and applying also requires a UI, the built-in local editor and local edit authorization. Pi's file mutation queue serializes the final exact-byte check and replacement. Switching branches or ending the session invalidates pending plans.
- This is literal, single-file text replacement, not a semantic rename across
  the project.

### `stash.ts`

Saves editor drafts.

- `prompt_stash` tool: `save`, `list`, `restore`, `delete`. Text is up to 20,000
  characters and ids up to 80.
- `/stash` lists drafts in a viewer. `/stash pop` restores the latest one into
  the editor.
- `alt+s` stashes the current draft, or swaps it with the latest one.
- Keeps the last 30 drafts in `~/.local/share/pi/prompt-stash.json`. This path
  does not read `XDG_DATA_HOME`.

### `context.ts` and `lib/overflow.ts`

`/context` shows token usage per snapshot. It has three forms: `list`,
`search <text>` and `clear`.

Large tool output is stored instead of being sent in full. Research output over
the limit is kept and the model reads it through `context_search` and
`context_get`. Snapshots are kept per session, the last 12, and cleared on
session change.

### `btw.ts`

`/btw <question>` answers a side question without adding it to the session.

- Requires TUI or RPC and a selected model.
- Sends the last 12,000 characters of conversation, masked, with a 512 token
  limit. The call is recorded as a telemetry `model.request`.
- The answer is in memory and clears on the next prompt, a session change or a
  compaction. An empty `/btw` clears it immediately.
- In the TUI the answer opens in a noncapturing panel at the top right. Press
  `alt+shift+b` to open the full question and answer in a scrollable viewer.
  The answer is not expanded automatically.

### `predict.ts`

Shows a grey suggestion for the next message after a reply.

- Only in TUI mode, after a final reply with text that was not aborted, with no
  pending messages and an empty editor.
- `Tab` accepts. `Esc` dismisses. Typing clears it.

### `runs.ts`

`/runs` shows the current session's operations and recent activity. It needs
TUI or RPC.

### `analytics.ts`

`/stats` shows local run history and cost.

- `/stats` summary: operations, recent work and cost.
- `/stats cache [30d]`: cache reads and writes reported by the provider.
- `/stats friction [30d]`: operation counts. `friction audit` compares the last 30
  days with the 30 before.
- Needs a trusted project for arguments.
- Writes to the local telemetry store and starts OpenTelemetry export when
  enabled. See [Telemetry](../telemetry.md).

---

## Interface

### `editor/`

A modal, Vim-style prompt editor with a transcript reader.

- `/vim` opens the transcript reader.
- Neovim: `neovim.ts` writes the current text to a `0600` temporary file and
  runs `nvim` with inherited terminal streams.
- Clipboard: `pbcopy` and `pbpaste` on macOS, `wl-copy` under Wayland and
  `xclip` under X11, chosen from `WAYLAND_DISPLAY` and `DISPLAY`.
- Setting `hideThinkingBlock` hides thinking text. `tuiMode` selects the layout.
- The prompt's bottom border shows the mode, coloured by what keys will do:
  accent for Insert and search, muted for Normal, warning for a selection.
- The reader has its title, mode and row position in a rule above the
  transcript and its key hints in a rule below.

### `header.ts`

Shows model, thinking level and session information at the top. Hidden when
`quietStartup` is `true`. Shortens the workspace path with the home directory.
The wordmark's gradient is derived from the theme's accent colour.

### `statusline.ts`

A custom footer with the active model, thinking level and session status.
The context meter turns to the warning colour at 75% and to the error colour
at 90%. Icons need a Nerd Font; see `PI_GLYPHS` in
[lib/ui](./lib.md#conventions).

### `activity.ts`

A panel at the top right for running and failed subagents, hidden on
terminals narrower than 84 columns. Elapsed times update every second. When
the last task ends without a failure, the panel says so for about 1.8 seconds
and then hides until the next task starts.

### `notify.ts`

Sends a desktop or tmux notification when the agent settles and the terminal is
not focused.

- Enables focus reporting in TUI mode, so it knows whether the terminal is
  focused. If focus has never been reported, it still notifies.
- Under tmux, sets `@notify-icon` on the pane and clears it when the agent
  starts again.

### `commands.ts`

`/palette` and `alt+shift+c` open the command palette. `/commands [extension|prompt|skill]`
lists commands by origin.

### `ask.ts`

The `ask` tool asks the user a single question (up to 300 characters) or up to
five questions, each with 2–8 options of up to 120 characters. Choices wrap in
the dialog. Custom answers and comments accept multiple lines, up to 2,000
grapheme clusters, with a live count and submission blocked over the limit. It
uses the shared choice dialog in [lib/ui](./lib.md#tui-components).

### `notifications.ts`

`/notifications` browses the latest 50 masked notifications in memory for the
current session. Select an entry to read its message; entries over 20,000
characters are capped with a visible truncation notice. `/notifications clear`
removes the history. Entries are not persisted or added to model context.

### `ui-preview.ts`

`/ui-preview` renders the samples in `lib/ui/gallery.ts` from the real
components. Use it to check layout changes in `lib/ui/`.

| Key       | Action                                        |
| --------- | --------------------------------------------- |
| `↑` / `↓` | Previous or next component                    |
| `s`       | Next state of the component                   |
| `h` / `l` | Narrower or wider: 40, 80, 120 or 160 columns |
| `Enter`   | Send keys to the sample until it closes       |
| `Esc`     | Close                                         |

### `packages.ts`

`/packages [global | <name>]` shows configured domains, skills, prompts, agents and extensions in this checkout. Tab completion lists domain names.

### `skill.ts`

`/skill` finds and installs skills from skills.sh into `<cwd>/.pi/skills/<name>`.
A bare word is a search query. `add` takes `owner/repo` or `owner/repo@skill`.

- `.pi/skills-sh.json` records the source of each installed skill. Only those
  skills can be removed, updated or replaced; handwritten skills are left alone.
- Each install and update asks for confirmation, then offers `/reload`.
- Uses the `skills` library in a temporary directory. Telemetry, the lock file
  and `.gitignore` edits are turned off.

### `doctor.ts`

`/doctor` checks the running install against the checkout. It is read-only and
needs TUI or RPC.

- `/doctor skills` runs static checks on repository skills and their
  `source.json`.
- `/doctor budget` estimates the token cost of loaded tools and skills.
- The default report compares `dist/agent/` JSON files and effective settings with
  the checkout, and says only whether they match.

---

## Subagents

### `subagents/`

The `subagent` tool runs a named agent definition in a child `pi` process.

Input takes exactly one mode:

- `agent` and `task`: one run.
- `tasks`: several runs in parallel.
- `chain`: ordered runs. `{previous}` in a step is replaced with the prior
  step's output.

Behavior:

- Agents are resolved in this order: trusted project `.pi/agents/`, then
  `agents/` in the agent directory, then bundled agents of enabled domains. Bundled definitions are limited to known read-only tools. Custom project and profile definitions retain their declared capabilities outside restricted reviews, subject to runtime policy and available extensions.
- The masked task goes over stdin. The child prompt uses a private temporary file and includes project context only for trusted projects. Children load explicitly selected extensions and inherit an allowlist of system, provider, telemetry and selected tool variables, not the full parent environment. Custom providers or MCP tools that depend on automatic extension discovery may be unavailable.
- Timeouts abort the child and escalate its termination.
- `git_history` is added to child agents that list it in `tools`. It reads
  local Git history through `packages/shared/git-workspace.ts`.
- Each dispatch supports up to eight tasks, four at a time, with a 64 KiB task limit and a ten-minute deadline.
- Each run is recorded through the telemetry `subagent` operation, with the
  child's summed tokens and cost. The child gets the dispatch span's trace
  context in `TRACEPARENT` and does not write to the local store.

Remaining files: `runner.ts` (scheduling), `child.ts` (child process),
`history.ts` (the `git_history` tool).

---

## Tests

The Vim prompt of the `editor` extension is tested against Neovim; see
[Helpers › Tests](./lib.md#tests) for the UI, security and integration suites.
