---
sidebarTitle: UI kit
---

# @devastion/ui

The UI kit: the library extensions use to ask the user and show state, so every extension's menus, dialogs and
displays look and behave the same. It is not an extension (it is not in the plugins package or `agent.config.ts`), has
no options, and peer-depends on `@earendil-works/pi-coding-agent` and `@earendil-works/pi-tui` at the pinned release.

| Entry                       | Contents                                                                                                |
| --------------------------- | ------------------------------------------------------------------------------------------------------- |
| `@devastion/ui/dialogs`     | `createDialogs(pi, source)` → `select`, `multiSelect`, `confirm`, `input`, `editor`, `wizard`           |
| `@devastion/ui/views`       | `scrollView`: long read-only text the user scrolls and closes; `chatView`: a chat panel over an overlay |
| `@devastion/ui/display`     | `statusText`, `widgetLines`, `keyHints`, `truncate`: text for `setStatus`, `setWidget` and hints        |
| `@devastion/ui/overlay`     | `openSidePanel`: a side panel on the right that shows lines without taking keyboard focus               |
| `@devastion/ui/agent-state` | `watchAgentState(pi, listener)`, `nextAgentState`: the Agent state, for showing it outside the terminal |

## Dialogs

Create them once per extension, then pass the context to each call:

```ts
import { createDialogs } from '@devastion/ui/dialogs';

const dialogs = createDialogs(pi, 'safety-gate');
const picked = await dialogs.select(ctx, {
  title: 'Run this command?',
  body: 'Matched rule: git push',
  options: [
    { value: 'once', label: 'Allow once' },
    { value: 'block', label: 'Block', description: 'the model is told why' },
  ],
});
if (picked !== undefined && 'value' in picked && picked.value === 'once') {
  // …
}
```

- Every dialog emits `user:blocked` (`USER_WAIT_EVENT`, payload `{ source, kind, summary }`, where `kind` is the dialog's
  method: `select`, `multiSelect`, `confirm`, `input`, `editor` or `wizard`) before it waits, so notifications reach the user. Do not emit it yourself.
- A dialog has a short `title` and an optional `body`, which scrolls with shift+↑↓ when long; `signal` (on every dialog but
  `editor`) closes it as a cancel.
- `select` resolves to `{ value }`, `{ other }` (the user's own answer, with `other: {}`) or `undefined` on cancel.
  `multiSelect` resolves to `{ values, other? }` or `undefined`; `confirm` to a boolean; `input` and `editor` to the
  text or `undefined`.
- `wizard` asks several questions (`select`, `multiSelect` or `input` steps) in one dialog, a tab each, and a last tab
  to review and submit. It resolves to an answer per step, in step order, or `undefined` when cancelled.

Extensions never call `ctx.ui.select`, `confirm`, `input`, `editor` or `custom` themselves: the Oxlint rule
`ui/no-direct-dialogs` (`lint/ui.ts`) rejects it everywhere in `packages/` except the kit. `notify`, `setStatus` and
`setWidget` stay allowed. A dialog's optional `summary` replaces the title in its User wait announcement.

The dialogs check nothing about `ctx.hasUI`: without a UI, the caller decides what to do (the question tool tells the
model to proceed on its best assumption).

## Chat view

`chatView(ctx, { title, turns, ask, initialQuestion?, signal? })` shows a chat panel over the screen (an overlay at the
top centre, 80% wide). It lists the earlier `turns` (`{ question, answer }`), then asks each question the user types:
`ask(question, reply, signal)` streams the answer into `reply.append(delta)` and ends it with `reply.finish(error?)`.
The panel resolves `true` when it closes and `false` when no overlay could be shown (RPC, print), so the caller can
fall back to a notification.

- The extension keeps the thread and saves it; the view only shows it. `signal` closes the panel and aborts a reply.
- A reply runs one at a time: Enter while one runs does nothing, and the hints say so.
- Esc during a reply aborts its `signal`; `finish` must still be called, which the caller does with the partial text.
  Esc with no reply closes the panel.
- pgup/pgdn scroll the transcript, the newest turn at the bottom.
- A chat panel is not a User wait: it does not emit `user:blocked`, since the user is asking questions of the session
  while the main agent keeps working.

## Side panel

`openSidePanel(ctx.ui, { title, lines, onFitChange })` opens a bordered panel anchored right (28% wide, at least 28
columns, up to 60% of the height) that never takes keyboard focus, and returns `setLines`, `setHidden`, `scroll(rows)`
and `close`. It hides below 100 columns and calls `onFitChange(fits)` when that flips, so the caller can
show the same lines elsewhere. Open it only in the terminal UI (`ctx.mode === "tui"`), and `close()` it on
`session_shutdown`. Used by the todo extension's overlay.

## Agent state

`watchAgentState(pi, { start, change, stop })` derives the session's Agent state from Pi's events, for extensions
that show it outside the terminal (`tmux`, `hammerspoon`), so every host shows the same state:

| Event                                 | State                                                    |
| ------------------------------------- | -------------------------------------------------------- |
| `session_start`                       | `idle` (`start(ctx)` is called)                          |
| `agent_start`                         | `working`                                                |
| `user:blocked` (a dialog's User wait) | `waiting`                                                |
| `ui_prompt_end` while `waiting`       | `working` if a run is in progress, else the state before |
| `agent_settled`                       | `done`, or `idle` when the run was aborted (Escape)      |
| `session_shutdown`, or a new session  | `stop()` is called                                       |

`change(state, wait?)` is called only when the state changes; `wait` is the `user:blocked` payload while the state is `waiting` (a dialog that replaces another while waiting updates it without a call). Only interactive sessions (`ctx.mode === "tui"`) report:
print, JSON and RPC runs, a Subagent among them, call nothing. `nextAgentState` is the pure step the watcher uses.

## Keys

| Key                               | In a menu                                   |
| --------------------------------- | ------------------------------------------- |
| ↑↓ (`tui.select.up`/`down`), j/k  | move                                        |
| g / G                             | first / last row                            |
| page up/down (`tui.select.page*`) | move a page                                 |
| 1–9                               | pick that row (toggle it in a multi-select) |
| space                             | toggle (multi-select)                       |
| enter (`tui.select.confirm`)      | select, or finish a multi-select            |
| escape (`tui.select.cancel`)      | cancel; in a text field, back to the menu   |
| tab / shift+tab, h/l, ←→          | next / previous wizard tab                  |

The bindings in parentheses are Pi's and follow the user's `keybindings.json`. In a text field every letter is typed,
never a navigation key.

## Fallbacks

Where `ctx.ui.custom()` is unavailable (RPC mode), each dialog uses Pi's built-in ones instead:

| Kit call      | Fallback                                                           |
| ------------- | ------------------------------------------------------------------ |
| `select`      | built-in `select`; descriptions after the labels, body under title |
| `multiSelect` | repeated `select` with checkboxes and "Done"                       |
| `wizard`      | one step after another, then a `confirm` of the answers            |
| `confirm`     | built-in `confirm`                                                 |
| `input`       | built-in `input`                                                   |
| `scrollView`  | `notify` with the first 20 lines                                   |
| other answer  | built-in `input` after the menu                                    |

`editor` always uses Pi's built-in editor. `chatView` has no fallback: it resolves `false`, and the caller notifies.

## Theme

The kit styles only with the active theme's tokens (`theme.fg('accent' | 'muted' | …)`), never fixed colours, so it
follows whichever theme is active.
