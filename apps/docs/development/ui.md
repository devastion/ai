# @devastion/ui

The UI kit: the library extensions use to ask the user and show state, so every extension's menus, dialogs and
displays look and behave the same. It is not an extension (it is not in the plugins package or `agent.config.ts`), has
no options, and peer-depends on `@earendil-works/pi-coding-agent` and `@earendil-works/pi-tui` at the pinned release.

| Entry                       | Contents                                                                                                |
| --------------------------- | ------------------------------------------------------------------------------------------------------- |
| `@devastion/ui/dialogs`     | `createDialogs(pi, source)` → `select`, `multiSelect`, `confirm`, `input`, `editor`, `wizard`           |
| `@devastion/ui/views`       | `scrollView`: long read-only text the user scrolls and closes                                           |
| `@devastion/ui/display`     | `statusText`, `widgetLines`, `keyHints`, `truncate`: text for `setStatus`, `setWidget` and hints        |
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

- Every dialog emits `user:blocked` (`USER_WAIT_EVENT`, payload `{ source, summary }`) before it waits, so
  notifications reach the user. Do not emit it yourself.
- A dialog has a short `title` and an optional `body`, which scrolls with shift+↑↓ when long; `signal` closes it as a
  cancel.
- `select` resolves to `{ value }`, `{ other }` (the user's own answer, with `other: {}`) or `undefined` on cancel.
  `multiSelect` resolves to `{ values, other? }` or `undefined`; `confirm` to a boolean; `input` and `editor` to the
  text or `undefined`.
- `wizard` asks several questions (`select`, `multiSelect` or `input` steps) in one dialog, a tab each, and a last tab
  to review and submit. It resolves to an answer per step, in step order.

Extensions never call `ctx.ui.select`, `confirm`, `input`, `editor` or `custom` themselves: the Oxlint rule
`ui/no-direct-dialogs` (`lint/ui.ts`) rejects it everywhere in `packages/` except the kit. `notify`, `setStatus` and
`setWidget` stay allowed. A dialog's optional `summary` replaces the title in its User wait announcement.

The dialogs check nothing about `ctx.hasUI`: without a UI, the caller decides what to do (the question tool tells the
model to proceed on its best assumption).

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

`change(state)` is called only when the state changes. Only interactive sessions (`ctx.mode === "tui"`) report:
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

`editor` always uses Pi's built-in editor.

## Theme

The kit styles only with the active theme's tokens (`theme.fg('accent' | 'muted' | …)`), never fixed colours, so it
follows the theme each agent ships.
