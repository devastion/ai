# @devastion/tmux

Shows the agent's **Agent state** in its tmux window, so a status line can mark which windows have an agent working,
waiting for you or finished. Compiled into the agents that list `tmux` in `apps/agents/agent.config.ts`.

- Entry: `src/index.ts`; the tmux arguments: `src/commands.ts`. The state rules come from the UI kit
  (`@devastion/ui/agent-state`, [UI kit](../development/ui#agent-state)).
- Options: `src/config.ts`, key `tmux` in `extensions.json`: `enabled` (default `true`; takes effect on `/reload`).

## Behaviour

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

## Notifications inside tmux

tmux drops a bare OSC 777, so [`notify`](./notify) wraps its notification in tmux's passthrough when `$TMUX` is set.
The pane needs `allow-passthrough on`.

<!--@include: ../.vitepress/options/tmux.md-->
