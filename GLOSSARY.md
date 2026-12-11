# Agent builds

Several branded coding agents built from one fork of Pi, each a native binary with its extensions compiled in.

## Language

### Agents

**Agent**:
A branded coding-agent product this repo builds, with its own name, **Config directory**, **Extensions** and **Settings**.
_Avoid_: CLI, brand, binary (for the product)

**Agent config**:
The single definition of every **Agent** and of the **Shared defaults** they inherit.
_Avoid_: brand config

**Shared defaults**:
The **Extensions**, **Settings** and bundled **Options** every **Agent** inherits unless it overrides them.
_Avoid_: defaults (alone)

**Config directory**:
An **Agent**'s dot-prefixed per-user directory name; without the dot it is the agent's **XDG name**.
_Avoid_: agent dir

**XDG name**:
The **Config directory** without its dot, used under each XDG base directory.

### The fork

**Fork**:
This repo's Pi: the upstream Pi packages of one pinned release, installed from npm, plus the **Fork patches**. It carries no **Branding**.
_Avoid_: vendor, upstream

**Fork patch**:
A change to an installed Pi package that an **Extension** cannot make, or to a compiled-in third-party **Extension**, applied when dependencies are installed.

**Patch id**:
The stable name of one **Fork patch** change; a patch file holds every id for its package, and each id has its own entry in the fork patches page.

**Sync**:
Moving the pinned Pi release forward and updating the **Fork patches** to match.
_Avoid_: upgrade, rebase (for the whole operation)

**Branding**:
The build step that gives an **Agent**'s binary its name, **Config directory** and command.
_Avoid_: brand (as a verb), rebranding

### Extensions

**Extension**:
A package that adds commands, tools or event handlers to an **Agent**, compiled into its binary. First-party extensions are named under the **Scope**; all others are third-party.
_Avoid_: plugin, add-on

**Plugin**:
The build input that lists an **Agent**'s compiled-in **Extensions** (the plugins package and its manifest).
_Avoid_: plugin (for a single **Extension**)

**Scope**:
The npm scope that names first-party **Extensions**.

**UI kit**:
The shared library **Extensions** use to ask the user and show state, so every **Extension**'s menus, dialogs and displays look and behave the same. It is not itself an **Extension**.
_Avoid_: TUI, pi-tui (Pi's own terminal library), widgets (alone)

**Vim mode**:
Modal, Vim-style editing of the prompt, provided by the vim **Extension**. The prompt starts in its Insert mode.
_Avoid_: vi mode, modal editor

**Telemetry**:
Metadata about an **Agent**'s sessions, turns, model calls and tool calls, recorded for the user who runs it, never their content.
_Avoid_: analytics, tracking, logs, observer

**Redaction**:
Replacing a secret in what the model sees or the session keeps with a marker naming its kind.
_Avoid_: masking, scrubbing, obfuscation

### Configuration

**Settings**:
Pi's own configuration (`settings.json`), which an **Agent** can ship defaults for.
_Avoid_: options, config

**Options**:
An **Extension**'s user-configurable values, kept in `extensions.json` under the extension's name.
_Avoid_: extension settings, config

**Layer**:
One source of **Settings** or **Options** in precedence order, lowest first: default, bundled, user, project.

**Bundled defaults**:
The **Layer** shipped beside an **Agent**'s binary, written from the **Agent config**.
_Avoid_: defaults (alone)

**Project trust**:
A user's decision that a project's own **Settings** and **Options** files may be read.

**Tighten-only**:
Said of an **Option** that the project **Layer** may make stricter but never loosen or replace.
_Avoid_: locked, read-only (for options)

### Workspace

**Workspace tooling**:
A repo-internal developer package under `tools/` that is never compiled into an **Agent**, such as the **Harness** and **Evals**.
_Avoid_: tools (that word means model-callable **Tools**)

**Harness**:
The **Workspace tooling** that runs a built **Agent** in a clean environment against a **Mock model**, either checking what it did or handing it to a person to run by hand.
_Avoid_: ext-harness, test runner

**Mock model**:
A local, scripted model endpoint that answers an **Agent** with fixed text and tool calls, so runs are deterministic and need no credentials.
_Avoid_: fake provider, stub

**Evals**:
The **Workspace tooling** that measures an **Agent**'s behaviour on task fixtures with a real model, scored by deterministic checks and by assertions a judge model grades; a **Skill**'s cases also run against a **Baseline**.
_Avoid_: benchmarks (startup and size measurements), tests

**Fixture**:
The task project an **Evals** case copies into a fresh workspace for the **Agent** to work on; several cases can share one.
_Avoid_: test data, sample repo

**Baseline**:
The same **Evals** case run with the **Skill** under test removed from the **Agent**, so the gain from the **Skill** is measured, never assumed.
_Avoid_: control

**Trigger eval**:
An **Evals** query that checks a request makes the model load the **Skill** it should, or, for a negative query, leave it unloaded; queries are split into train and validation sets and pass at a trigger rate of 0.5.
_Avoid_: routing eval

**Verify**:
The checks run on built **Agents**: branding, the settings **Layers**, the interactive UI, the extensions schema and the **Bundled resources**.
_Avoid_: settle check, test

**Coding standards**:
The judgement calls a review applies to a change, beyond what the automated checks enforce.
_Avoid_: style guide, lint rules

### Inside a running agent

**Tool**:
A model-callable function an **Agent** offers the model, built into Pi or registered by an **Extension**.
_Avoid_: command (a **Command** is user-invoked)

**Command**:
A user-invoked `/name` action registered by an **Extension**.
_Avoid_: tool

**Skill**:
Instructions the model loads when a task matches the skill's description.
_Avoid_: workflow, playbook

**Trigger**:
A kind of request a **Skill**'s description claims, which makes the model load it; no two **Bundled resources** claim the same one.
_Avoid_: keyword

**Prompt template**:
A user-invoked `/name` message that takes arguments.
_Avoid_: prompt (alone), command (a **Command** comes from an **Extension**)

**Bundled resource**:
A **Skill** or **Prompt template** shipped with an **Agent**; a user's or trusted project's file of the same name replaces it.
_Avoid_: built-in skill, default prompt

**Deferred tool**:
A **Tool** that is registered but not declared to the model until `tool_search` loads it on request, such as the LSP tools and an MCP server's tools with `"exposure": "deferred"`.
_Avoid_: hidden tool, lazy tool

**Background process**:
A long-running shell command, such as a dev server or watcher, that the `process` **Tool** keeps running outside the turn until it is stopped or the session ends.
_Avoid_: job, daemon

**Terminal session**:
An interactive program, such as a REPL, debugger or TUI, that the `terminal` **Tool** runs in a tmux session on the **Agent**'s private tmux server, so the model can type into it and read its screen; it ends when stopped or when the session ends.
_Avoid_: tmux session (the user's own), **Background process**

**User wait**:
A point where the **Agent** cannot go on until the user answers, such as an `ask` **Action** or a question; it is announced so notifications can reach the user.
_Avoid_: blocked (a `block` is an **Action**)

**Agent state**:
What an interactive session is doing now, shown to the user outside it: _working_, _waiting_ (during a **User wait**), _done_ (it settled after completing its work) or _idle_ (nothing to report: a new session, a _done_ the user has seen, or interrupted work).
_Avoid_: status, blocked (for _waiting_)

**Statusline**:
The rows under the prompt that show where the session is, its model, context use and cost, and the **Extension statuses**.
_Avoid_: footer, status bar

**Extension status**:
A short label an **Extension** posts for the **Statusline** to show, such as that **Plan mode** is on.
_Avoid_: status (alone), **Agent state**

**Banner**:
The **Agent**'s startup header in an interactive session: its name in block letters above details about the host and the session.
_Avoid_: logo, splash, startup header (Pi's own, which the **Banner** replaces)

**Integration**:
Code that runs inside another host program, such as a Hammerspoon Spoon, and receives **Agent states** from an **Extension**; it is not compiled into an **Agent**.
_Avoid_: plugin, extension (for the host-side code)

**PiPilot**:
The Hammerspoon Spoon that runs its own `pi --mode rpc` process per project and sends it prompts from a hotkey. It is an **Integration**; the **Pi Spoon** shows the terminal sessions instead.
_Avoid_: pilot, RPC client

**Pi Spoon**:
The Hammerspoon Spoon that shows **Agent states** from the **Extension** `hammerspoon` in the menu bar and keeps the Mac awake while agents work.
_Avoid_: Pi (for the Spoon), Hammerspoon plugin

### Working on the session

**Goal**:
An objective the user sets that the **Agent** keeps working toward across turns, without new prompts, until the model reports it met or blocked, a limit stops it, or the user pauses it.
_Avoid_: task, mission, loop (for the objective)

**Checkpoint**:
A snapshot of the project's working tree taken at the start of a turn, which the user can restore when they branch the session to that point.
_Avoid_: stash, backup, savepoint

**Side question**:
A question the user asks beside the session, answered from its conversation without adding to it; its thread can be handed back to the session as a summary.
_Avoid_: aside, tangent, btw (for the question itself)

**Review session**:
A branch of the session, started from its beginning, in which the model reviews one target (uncommitted changes, a base branch, a commit or a pull request) before the user returns to where they were.
_Avoid_: review mode, code review (for the session)

### Plan mode

**Plan mode**:
A read-only state of a session in which the model may only explore and must answer with a **Plan**.
_Avoid_: read-only mode, dry run

**Plan**:
The numbered steps the model proposes, in **Plan mode** or through the `plan` **Skill**; once the user approves one in **Plan mode**, its steps become the open items of the todo list.
_Avoid_: proposal, spec

### Safety gate

**Safety gate**:
The **Extension** that decides, before a **Tool** call runs, whether it is allowed, needs the user's confirmation, or is blocked.
_Avoid_: permission system, guard

**Rule**:
A matcher of one class, command or path, paired with an **Action**; built-in rules have stable ids.

**Action**:
What the **Safety gate** does with a matching **Tool** call: `allow`, `ask` or `block`; the strictest matching action wins.
_Avoid_: mode, verdict, decision

**Protected path**:
A path whose reads or writes a path **Rule** restricts, such as a **Secret file**, `.git/` or an **Agent**'s **Config directory**.

**Secret file**:
A **Protected path** that holds credentials (`.env*`, private keys, credential files), recognised by its path, never by its content.

### Diagnostics

**Diagnostic**:
One type or lint finding, as file, line, rule and message.

**Checker**:
A project command that produces **Diagnostics**, such as `tsc`, `oxlint`, `ruff` or `pyright`, or a **Language server**, reported as `lsp:<language>`.
_Avoid_: linter (too narrow)

**Language server**:
A per-language program the `tools` **Extension** starts to look up code (hover, definition, references, symbols) and to report **Diagnostics**.
_Avoid_: LSP (the protocol), indexer

**Test runner**:
A project command that runs tests and reports results per test, such as `vitest`, `vp test` or `pytest`.
_Avoid_: test framework

**Target files**:
The files a diagnostics call reports on: the model's paths, else the files changed by `write`/`edit` in the session plus the files git reports as changed.

**Settle check**:
The **Checkers** run on the files a run changed, just before the **Agent** settles; their errors go back to the model, up to an attempt limit.
_Avoid_: verify (that is the check on built **Agents**)

### Worktrees

**Session worktree**:
The git worktree under `.worktrees/<feature>` that one coding session in this repo works in, so sessions never share files; the main checkout belongs to the user.
_Avoid_: Task worktree (created by the `worktree` **Tool**)

**Task worktree**:
A git worktree and branch for one task, created by the `worktree` **Tool** under the repo's worktree directory.
_Avoid_: workspace, sandbox

### Subagents

**Subagent**:
A separate run of the same **Agent** binary with its own context, started by the `subagent` **Tool** to do one scoped task and return only its final result.
_Avoid_: agent (an **Agent** is the branded product), child agent

**Subagent definition**:
A Markdown file (name, description, tools, model, prompt) that says what a named **Subagent** is; bundled ones can be overridden by name from the user's and a trusted project's `subagents/` directory.
_Avoid_: agent definition, persona

### Git

**Task worktree**:
A git worktree and branch made for one task, under the repo's worktree directory, so agent work stays out of the checkout the user works in.
_Avoid_: task branch (for the whole)

**Task base**:
The branch a **Task worktree** was created from, recorded in the branch's `taskBase` config. Its branch is updated from it and landed onto it.
_Avoid_: parent, upstream

**Landing**:
Fast-forwarding the **Task base** to the commits of a **Task worktree** branch, so the base contains them, without a merge commit.
_Avoid_: merging (for this), deploying, publishing
