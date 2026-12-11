# @devastion/notify

Terminal notifications (OSC 777, supported by Ghostty) when the agent finishes its work and when it waits for the user.
Compiled into the agents that list `notify` in `apps/agents/agent.config.ts`.

- Entry: `src/index.ts`; the escape sequences: `src/osc.ts`.
- Options: `src/config.ts`, key `notify` in `extensions.json`:
  - `enabled` (default `true`; takes effect on `/reload`).
  - `onlyWhenUnfocused` (default `true`): notify only while the terminal is not focused.

## Behaviour

- It runs in the interactive terminal UI only (`ctx.mode === "tui"`). In print, JSON and RPC mode it writes nothing to
  stdout, so output and JSON stay clean; a **Subagent** run is print mode and stays silent too.
- The title is `<agent name>: <project dir name>`. The body is `finished` when the agent has settled (`agent_settled`: Pi
  will not continue on its own), or the text of a `user:blocked` event (below).
- Focus: the extension turns on terminal focus reporting (DECSET 1004) and tracks focus in and out. Until the terminal
  has reported focus once, it counts as unfocused, so the notification is sent.
- A terminal without OSC 777 ignores the sequence. A failed write is swallowed.
- Inside tmux (`$TMUX` set) the sequence is wrapped in tmux's passthrough (`ESC Ptmux; … ESC \`), since tmux drops a
  bare OSC 777; the pane needs `allow-passthrough on`.

## Event `user:blocked`

A public contract between extensions that wait for the user and this one. The [UI kit](../development/ui)'s dialogs
emit `user:blocked` (`USER_WAIT_EVENT`) on `pi.events` with the payload `{ source: string, kind?: string, summary: string }`
each time they start waiting for the user. The dialogs do not check for a UI themselves; each caller opens a dialog only
when `ctx.hasUI` is true:

| `source`      | Emitted by                   | `summary`                                                                            | Notification body           |
| ------------- | ---------------------------- | ------------------------------------------------------------------------------------ | --------------------------- |
| `safety-gate` | `@devastion/safety-gate` ask | `<tool>: <reasons of the rules>`                                                     | `needs approval: <summary>` |
| `question`    | `@devastion/question`        | the prompt, or `<n> questions`                                                       | `question: <summary>`       |
| `plan-mode`   | `@devastion/plan-mode`       | the plan menu or editor title                                                        | `<summary>`                 |
| `answer`      | `@devastion/answer`          | the dialog title                                                                     | `<summary>`                 |
| `checkpoint`  | `@devastion/checkpoint`      | the restore dialog title                                                             | `<summary>`                 |
| `goal`        | `@devastion/goal`            | the current goal's objective                                                         | `<summary>`                 |
| `review`      | `@devastion/review`          | the title of each review dialog                                                      | `<summary>`                 |
| `tools`       | `@devastion/tools`           | `run <setup command>` or `remove worktree <slug>` (worktree), the dialog title (lsp) | `<summary>`                 |

`notify` imports neither package, only the event name from the UI kit. With `notify` off, the event has no listener. Other sources show their `summary` as is.

<!--@include: ../.vitepress/options/notify.md-->
