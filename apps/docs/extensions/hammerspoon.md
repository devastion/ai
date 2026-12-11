# @devastion/hammerspoon

Reports the agent's **Agent state** to the Pi Spoon in [Hammerspoon 2](https://www.hammerspoon.org/2/), which lists
running agents in the menu bar, notifies you when one needs you, focuses one on click, keeps the Mac from idle-sleeping
while any agent works or waits, and sends your selection, clipboard or a screen region's text to an agent. Compiled into the agents that list `hammerspoon` in `apps/agents/agent.config.ts`. The Spoon is an
**Integration** in `integrations/hammerspoon/`.

- Entry: `src/index.ts`; the message and the script `hs2` runs: `src/payload.ts`. The state rules come from the UI kit
  (`@devastion/ui/agent-state`, [UI kit](../development/ui#agent-state)).
- Options: `src/config.ts`, key `hammerspoon` in `extensions.json`: `enabled` (default `true`; takes effect on
  `/reload`).

## Behaviour

- It runs only in the interactive terminal UI, and only when `hs2` (Hammerspoon 2's command-line tool) is on `PATH`;
  otherwise it does nothing, silently.
- On each change it runs `hs2 --no-prompt` with `hs.spoons.Pi?.handle?.(<payload>)` on stdin, one `hs2` at a time so
  the Spoon receives states in order. A missing Spoon or a stopped Hammerspoon is ignored.
- While the agent is _working_ or _waiting_ it re-sends its state every 5 minutes. When the session ends it sends
  `ended`.
- Why it works this way: [Extension internals](../development/internals#agent-state-tmux-and-hammerspoon).

The payload (`AgentPayload`, `integrations/hammerspoon/Pi.spoon2/payload.d.ts`, imported by the extension as a type):

| Field                               | Value                                                                       |
| ----------------------------------- | --------------------------------------------------------------------------- |
| `id`                                | `<pid>:<session id>`                                                        |
| `state`                             | `working`, `waiting`, `done`, `idle` or `ended`                             |
| `cwd`, `pid`, `at`                  | working directory, process id, send time (ms since the epoch)               |
| `tmuxPane`, `tmuxSocket`, `tmuxBin` | in tmux only: `$TMUX_PANE`, the socket from `$TMUX`, the absolute tmux path |
| `bundleId`                          | the terminal app's bundle id (`$__CFBundleIdentifier`), when set            |
| `name`                              | the session's display name, when it has one                                 |
| `wait`                              | `{ kind, summary }` of the dialog the agent waits for, while `waiting`      |
| `last`                              | the first line of the last reply (at most 200 characters), with `done`      |

## The Spoon

`integrations/hammerspoon/Pi.spoon2` (workspace package `@devastion/hammerspoon-spoon`), written in TypeScript
(`init.ts` and sibling modules). Hammerspoon loads the compiled `init.js`; every emitted `.js` and `.d.ts` is committed,
and `vp run check` fails when they are stale.

Load it from the working tree in your Hammerspoon 2 `init.js`:

```js
hs.ipc.start(); // hs2 needs the IPC broker

hs.spoons.use('Pi', {
  path: '/path/to/this/repo/integrations/hammerspoon/Pi.spoon2',
  config: { features: { focus: true, awake: true } },
  start: true,
});
```

| Setting              | Default                     | Meaning                                                                                                                 |
| -------------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `features.focus`     | `true`                      | The menu bar item and the `focusWaiting` and `chooseSession` actions                                                    |
| `features.notify`    | `true`                      | A notification when an agent waits or finishes while you are not looking                                                |
| `features.awake`     | `true`                      | Prevent system idle sleep (`hs.power.preventSleep("systemIdle")`)                                                       |
| `features.clip`      | `true`                      | The `sendClipboard` action                                                                                              |
| `features.ocr`       | `true`                      | The `captureText` action                                                                                                |
| `terminals`          | `["com.mitchellh.ghostty"]` | Bundle ids searched for an agent's window, after its own `bundleId`; the first is launched when none has a window       |
| `notifyMinSeconds`   | `0`                         | A finished turn notifies only when it took at least this long                                                           |
| `notifyActions`      | `"all"`                     | Buttons on notifications: `all` (Reply, and Approve and Deny for a waiting confirm), `reply` or `none`                  |
| `announceWhenLocked` | `false`                     | While the screen is locked, a waiting agent is also spoken (`hs.speech`); its notification is time-sensitive either way |
| `awakeCapMinutes`    | `120`                       | The longest one awake period lasts; it renews once no agent is active                                                   |
| `staleAfterMinutes`  | `30`                        | A working or waiting agent not heard from for this long is dropped                                                      |

- **Menu bar**: an SF Symbol for the most urgent state (waiting, working, done, idle; the number of waiting agents as
  its title), hidden when no agent runs. The menu lists each agent (folder, state and how long), waiting first, then
  _Keep awake_ (Auto, On or Off, until the Spoon restarts), _Open Console_ and _Reload_. Choosing an agent focuses it
  (below); a _done_ agent becomes _idle_ (seen).
- **Seen**: a _done_ agent also becomes _idle_ when you bring its window or tmux pane into view, and its notification is
  withdrawn. The Spoon checks every 5 seconds and whenever a terminal window gains focus.
- **Focus**: in tmux, `tmux -S <socket> switch-client`, `select-window` and `select-pane` for the pane, and the terminal
  window whose title is the pane's title comes forward. Outside tmux, the window whose title is
  `<app title> - [<name> - ]<folder>`, matched by ` - <folder>` at its end (` - <parent>/<folder>` when two agents share a folder name); with no match, the terminal's only window, else the terminal comes forward and an
  alert says so. A terminal that is not running is launched. In tmux, a window title equals the pane title only with
  `set -g set-titles on` and `set -g set-titles-string '#{pane_title}'` in `tmux.conf`; without them, the terminal comes
  forward and the pane is switched.
- **In view**: the focused window is the agent's terminal and, in tmux, the agent's pane is the one shown with a window
  title equal to the pane's; outside tmux, its title matches, or no window of the terminal can be told apart.
- **Notifications**: when an agent enters _waiting_, or _done_ after a turn of at least `notifyMinSeconds`, and is not in
  view. One per agent; clicking it focuses the agent, and it is withdrawn once the agent no longer waits or is seen.
  Its buttons depend on `notifyActions`: a finished turn, or a waiting input, gets **Reply** (a text field: the text is pasted
  into the agent and sent with Enter, through tmux or ⌘V, as **Sending text** does, but without its state refusal, since a
  waiting agent is the one that needs the answer). With `all`, a waiting confirm also gets **Approve** (Enter, which takes the
  default Yes) and **Deny** (Escape, which answers No). Approve can allow a command without reading it in full: set
  `notifyActions` to `reply` to drop it. Each button refuses, with an alert, when the agent cannot be brought forward.
- **Awake**: while any agent is _working_ or _waiting_, until the cap, in Auto. The display still sleeps and locks as
  usual. `hs.power` keeps one assertion per sleep type for the whole Hammerspoon config: if your config already holds it,
  the Spoon leaves it alone (the menu says _held elsewhere_), and it releases only its own.
- **Sending text** (`sendClipboard`, `captureText`): the target is the agent in view, else the one heard from last. It
  is refused while that agent is _working_ or _waiting_. The Spoon first focuses the agent (as **Focus** does). In tmux
  the text then goes in with `load-buffer` and `paste-buffer -p` (a bracketed paste); elsewhere it brings the agent's
  window forward, pastes with ⌘V and puts your clipboard back. If that window is not in front within a second, it refuses and alerts instead. The text lands in the agent's input; you press Enter. `sendClipboard` copies the current selection with ⌘C (after
  you release the hotkey's modifiers) and sends the clipboard when nothing is selected. `captureText` runs
  `screencapture -i` (drag a region, Esc cancels), recognises its text with `hs.ocr` and sends it; that needs Screen
  Recording permission for Hammerspoon.
- **Lock and wake**: while the screen is locked, a waiting notification is time-sensitive. On unlock or wake the Spoon refreshes at once.
- **Permissions**: before **Sending text** types or copies with the keyboard, the Spoon checks Accessibility and event posting; before **Capture text**, Screen Recording. A missing one raises the matching system prompt and an alert, and nothing is sent.
- **URL**: `hammerspoon://pi?action=focusWaiting` and `hammerspoon://pi?action=chooseSession` run those actions, and `hammerspoon://pi?action=focus&id=<id>` focuses an agent. Only these three are accepted: any app or web page can open a URL, so the text-sending actions stay on hotkeys.
- **Chooser**: ⌥Return on an agent sends the clipboard to it, as **Sending text** does; plain Return focuses it.
- **Hotkeys**: four actions, `focusWaiting` (the agent waiting longest, else the one done last), `chooseSession` (a
  chooser of every agent), `sendClipboard` and `captureText`, exported as `bindings`, so Hammerspoon's generic
  `bindHotkeys()` binds them: `hotkeys: { focusWaiting: [['cmd', 'alt'], 'p'] }` in `use()`. An action whose feature is
  off shows an alert. The Spoon suggests no `defaultHotkeys`. An action name the Spoon does not have throws.
  `focus(id)`, `focusWaiting()`, `chooseSession()` and `sendClipboard()` stay methods of `hs.spoons.Pi`; the
  `sendClipboard()` method sends the clipboard as it is, with no ⌘C and no feature check.
- Settings it does not know (such as an older config's `inboxDir`) are ignored, with one warning in the Hammerspoon
  console. A malformed message is ignored and logged once per kind of problem.
- An agent leaves the menu when its process is gone (checked every 5 seconds with `ps`), or when a working or waiting agent is silent for `staleAfterMinutes`. `done` and `idle` agents send no heartbeat, so they stay until their process exits.
- The menu, the chooser and notifications show the session's name when it has one, else the folder. A waiting agent's row and chooser entry show the dialog's summary, and a finished turn's notification shows the first line of its reply.

The PiPilot Spoon, which runs its own `pi --mode rpc` processes from a hotkey, reports each project to this menu (as a
source `pilot` agent: choosing it opens PiPilot's panel, and sending text to it is refused). It is documented in
[PiPilot](../integrations/pipilot.md).

### Changing the Spoon

Before changing it, read the `hammerspoon2-spoons` skill (`.agents/skills/hammerspoon2-spoons/SKILL.md`).

1. Edit `Pi.spoon2/init.ts`, then `node integrations/hammerspoon/scripts/build.ts` and reload Hammerspoon.
2. After updating Hammerspoon 2, refresh the vendored types with `node integrations/hammerspoon/scripts/update-types.ts`
   (it finds the app with Spotlight; `--app <path>` overrides) and rebuild.

<!--@include: ../.vitepress/options/hammerspoon.md-->
