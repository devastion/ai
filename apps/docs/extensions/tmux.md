# @devastion/tmux

Two uses of tmux, compiled into the agents that list `tmux` in `apps/agents/agent.config.ts`:

- It shows the agent's **Agent state** in its tmux window, so a status line can mark which windows have an agent
  working, waiting for you or finished.
- It offers the model the `terminal` tool, which drives interactive programs (REPLs, debuggers, `psql`, TUIs) in
  **Terminal sessions** on a private tmux server.

- Entry: `src/index.ts`; the status-line arguments: `src/commands.ts`; the tool: `src/terminal/` (`args.ts` builds the
  tmux arguments, `manager.ts` runs them, `index.ts` registers the tool). The state rules come from the UI kit
  (`@devastion/ui/agent-state`, [UI kit](../development/ui#agent-state)).
- Options: `src/config.ts`, key `tmux` in `extensions.json`: `enabled` for the status line (default `true`; takes effect
  on `/reload`) and `terminal` for the tool.

## Agent state in the status line

- It runs only inside tmux (`$TMUX` and `$TMUX_PANE` set) and only in the interactive terminal UI. Print, JSON and RPC
  runs, a **Subagent** among them, write nothing, so a subagent never overwrites its parent's state.
- It sets the window option `@pi_state` on the window that holds the agent's pane (`set-option -w -t $TMUX_PANE`):
  `idle` when the session starts, then each change, and removes it when the session ends.

| Agent state | `@pi_state` |
| ----------- | ----------- |
| working     | `working`   |
| waiting     | `blocked`   |
| done        | `done`      |
| idle        | `idle`      |

- Two agents in split panes of one window share the option; the last write wins. A failing tmux is ignored.
- Why it works this way: [Extension internals](../development/internals#agent-state-tmux-and-hammerspoon).

## Using it in a status line

Read the option in `window-status-format`, and turn `done` into `idle` once you look at the window:

```tmux
set -g @pi-prefix "#{?#{==:#{@pi_state},working},… ,#{?#{==:#{@pi_state},blocked},! ,#{?#{==:#{@pi_state},done},✓ ,}}}"
setw -g window-status-format "#{E:@pi-prefix}#I #W"
set-hook -g after-select-window 'if -F "#{==:#{@pi_state},done}" "set-option -w @pi_state idle"'
```

## The `terminal` tool

For programs that need a live terminal, which the `bash` tool cannot hold open. Dev servers and watchers belong to the
`tools` extension's `process` tool. It is offered when `terminal.enabled` is set and `tmux` is on `PATH`; the agent
itself need not run inside tmux.

| Action  | Takes                                        | Does                                                                                |
| ------- | -------------------------------------------- | ----------------------------------------------------------------------------------- |
| `start` | `slug`, `input`                              | Opens a session running `input` (a shell command; default a shell); returns its id  |
| `send`  | `id`, `input`, `enter`                       | Types `input` literally, then presses Enter when `enter` is true                    |
| `keys`  | `id`, `keys`                                 | Presses tmux key names in order (`Enter`, `C-c`, `C-d`, `Escape`, `Up`); no text    |
| `read`  | `id`, `lines`                                | The last `lines` lines of screen and scrollback, and whether the program still runs |
| `wait`  | `id`, `pattern`, `fixed`, `timeout`, `lines` | Polls the screen until `pattern` (a regular expression, or a fixed string) appears  |
| `list`  |                                              | Every session this agent started, each with its state                               |
| `stop`  | `id`                                         | Ends the session                                                                    |

- Session ids are `<slug>-<n>`; a slug is 1 to 40 letters, digits, `_` and `-`.
- Every session lives on one private tmux server per agent process (`tmux -L <agent>-terminal-<pid>`), started without
  the user's `tmux.conf`, so the user's own sessions are never touched or listed.
- `start` and `list` give the command that watches a session, `tmux -L <socket> attach -t =<id>:`; the model is told to
  pass it on. tmux finds the socket through `TMUX_TMPDIR` (else `TMPDIR` or `/tmp`), so run it where those match the
  agent's, as in the shell that started it.
- A program that exits keeps its last screen (`remain-on-exit`): `read` shows it as exited with its code, and `wait`
  returns at once.
- `read` and `wait` return the last `lines` lines (default `terminal.readLines`, 200; at most `terminal.maxReadLines`,
  1000).
- `wait` gives up after `timeout` seconds (default `terminal.waitTimeoutSeconds`, at most `terminal.maxWaitSeconds`)
  and returns the last screen; an interrupted turn ends it too.
- Sessions start in the session's working directory, at `terminal.width` by `terminal.height`, with
  `PYTHON_BASIC_REPL=1` so Python's REPL does not garble the screen with colours.
- The private server is killed, and its socket file removed, when the session ends (quit, `/reload`, `/new`, resume, fork) and when the process
  exits.
- The safety gate checks `input` like `bash` (`commandTools`): the program `start` runs and every text `send` types.
  Key presses are not checked; the text they submit already was.
- So that text always goes through `input`, `keys` takes only tmux key names (`src/terminal/args.ts`, `isKeyName`): a
  single character or a named key (`Enter`, `Escape`, `Tab`, `BTab`, `BSpace`, `Space`, the arrows, `Home`, `End`,
  `PageUp`, `PageDown`, `PPage`, `NPage`, `IC`, `DC`, `Insert`, `Delete`, `F1` to `F12`, the `KP` keypad keys), each
  optionally prefixed with `C-`, `M-` or `S-`, or in the `^X` form. Anything else, such as `rm -rf x`, fails with an
  error that points the model to `send`. The keys follow `--`, so one starting with `-` is never read as a flag.

## Notifications inside tmux

tmux drops a bare OSC 777, so [`notify`](./notify) wraps its notification in tmux's passthrough when `$TMUX` is set.
The pane needs `allow-passthrough on`.

<!--@include: ../.vitepress/options/tmux.md-->
