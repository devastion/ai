---
sidebarTitle: PiPilot
---

# PiPilot (Hammerspoon)

**PiPilot** is a Hammerspoon 2 Spoon that hosts `pi --mode rpc` for your projects. A hotkey sends a prompt from any app
to a long-running Pi process for the project in front, attaches what is on screen as context, shows progress in the
menu bar and notifies you when a run settles. It lives in `integrations/hammerspoon/PiPilot.spoon2` and is built beside
the [Pi Spoon](../extensions/hammerspoon.md) (which shows the terminal sessions; PiPilot does not).

PiPilot runs its own Pi processes, one per project. Sessions you started in a terminal do not appear here.

## Setup

Load it in your Hammerspoon 2 `init.js`. `hs.ipc` is not needed:

```js
hs.spoons.use('PiPilot', {
  path: '/path/to/this/repo/integrations/hammerspoon/PiPilot.spoon2',
  config: { command: 'pi', path: '/opt/homebrew/bin:/usr/bin:/bin' },
  hotkeys: {
    prompt: [['cmd', 'alt'], 'p'],
    promptWithOcr: [['cmd', 'alt', 'shift'], 'p'],
    steer: [['cmd', 'alt'], 's'],
    abort: [['cmd', 'alt'], 'x'],
  },
  start: true,
});
```

The Spoon binds no keys by itself. Each action in `bindings` is bound through the `hotkeys` you pass, as with the Pi Spoon.

## Settings

| Setting               | Default               | Meaning                                                                                                                                                               |
| --------------------- | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `features.context`    | `true`                | Attach the front app, window title, selected text and Finder selection to each prompt                                                                                 |
| `features.ocr`        | `false`               | OCR the front window with every prompt (`promptWithOcr` does it for one prompt)                                                                                       |
| `features.panel`      | `true`                | The streaming reply panel, at the top right of the main screen                                                                                                        |
| `features.notify`     | `true`                | A notification when a run settles, and for `notify` requests from Pi's extensions                                                                                     |
| `features.menu`       | `true`                | The menu bar item                                                                                                                                                     |
| `command`             | `"pi"`                | The program to run, looked up on `path`. The default is stock Pi's `pi`: set it to your agent's binary                                                                |
| `args`                | `[]`                  | Extra arguments, such as `["--model", "…"]`                                                                                                                           |
| `path`                | `/opt/homebrew/bin:…` | The `PATH` the Pi process runs with                                                                                                                                   |
| `sessionDir`          | `null`                | Base folder for sessions, one subfolder per project root; `null` means `~/.local/state/pi-pilot/sessions`. The defaults name stock Pi, so set both for your own agent |
| `projects`            | `[]`                  | Project roots offered when the front window is not in a repository                                                                                                    |
| `idleShutdownMinutes` | `30`                  | An idle process is stopped after this long without activity                                                                                                           |
| `stopGraceSeconds`    | `5`                   | How long a stopping process has to finish its work before it gets a signal                                                                                            |
| `panelLines`          | `10`                  | Reply lines the panel shows, newest last                                                                                                                              |
| `panelSeconds`        | `8`                   | How long the panel stays after a run settles, unless pinned                                                                                                           |
| `maxContextChars`     | `8000`                | Longest text taken for each context item (selection, OCR)                                                                                                             |

## Actions

| Action          | What it does                                                                                             |
| --------------- | -------------------------------------------------------------------------------------------------------- |
| `prompt`        | Asks for a prompt and sends it to the project in front. While a run is going it is queued as a follow-up |
| `promptWithOcr` | As `prompt`, with the front window's text (OCR) attached                                                 |
| `steer`         | Asks for a steering message for the busiest process (the one running right now)                          |
| `followUp`      | Asks for a message to queue after the running process finishes its run                                   |
| `abort`         | Aborts the busiest process                                                                               |
| `newSession`    | Starts a new session in the most recently used process                                                   |
| `togglePanel`   | Shows or hides the panel for the most recently used process                                              |
| `switchProject` | Asks for a project root, starts its process if needed and shows its panel                                |

`processes()` returns each live process's root and state.

## Project in front

When a prompt starts, PiPilot looks at the frontmost window. It takes the file in the window's `AXDocument` attribute,
or a path in its title (a terminal's title, for example). From that path it walks up to the nearest directory with a
`.git` entry. If there is none, a chooser lists `projects` and the projects already running.

Each project has one process, started on first use, with its sessions under `sessionDir`.

## Context

Context is captured before the chooser opens, because the chooser takes focus. It is put in front of your text as a
labelled block:

- the front app and window title;
- the selected text of the focused element (`AXSelectedText`);
- the selected Finder item, when Finder is in front (macOS asks for Automation permission for Finder on first use);
- with OCR, the text of the front window, read from a snapshot of that window.

Each item is cut to `maxContextChars`. OCR reads the whole front window; choosing a region is not built yet.

## Progress and notifications

- **Menu bar**: `π` with the state of the busiest project: `!` waiting for your answer, `↻` retrying, `⇣` compacting,
  `…` running, `·` idle. Hidden when no process runs. Each project's submenu has Abort, New session, Show panel and
  Stop process.
- **Panel**: the project, its state, your last prompt, the last three tool calls and the reply, streamed as it arrives.
  Clicking it pins it open; a pinned panel stays until you hide it.
- **Notification**: when a run settles, with the first line of the reply, or the error or abort reason. Clicking it opens
  the panel. Only runs that started since the last settle notify, so follow-up work inside one run gives one notification.

## Dialogs from Pi's extensions

Dialogs Pi's extensions request are shown one at a time, as choosers:

- `select` lists the options; `confirm` offers Yes and No; `input` is a text field; `editor` is a single line, prefilled.
- A dialog that times out, or whose chooser is dismissed, is answered as cancelled.
- A new prompt, steer or dialog replaces a chooser that is open, which cancels the earlier one.

While a dialog waits, the menu shows which project is asking.

## Shutdown

- A project process stops when it has been idle for `idleShutdownMinutes`, or when you choose Stop process. PiPilot closes
  Pi's input so it finishes its work, then after `stopGraceSeconds` sends SIGTERM; two seconds later, if it is still
  running, it sends SIGINT, which Pi treats as a second signal and exits at once
  (Pi's RPC shutdown rules).
- On reload or quit, `shutdown()` closes the input and terminates every process at once, so none outlives the Spoon.

## What is not built yet

- Region OCR, and choosing an OCR region by dragging.
- Showing Pi's `setStatus` and `setWidget` requests. They are received and ignored.
- Resuming the last session of a project on start. Each process starts with `get_state` and then uses whatever session
  Pi opens in `sessionDir`.
- Focusing a terminal from the panel: RPC processes have no terminal, so clicking the panel pins it instead.
- Multi-line prompts and editors: the chooser is a single line.

## Protocol

PiPilot speaks Pi's RPC protocol (`pi --mode rpc`): one JSON record per line on stdin and stdout,
split on `\n` only (U+2028 and U+2029 are valid inside JSON strings), with replies matched by `id`. Commands are
written with `hs.task`'s `sendInput`, and its stdin is never closed until shutdown. A successful `prompt` only means Pi
accepted it; PiPilot marks a process idle only on `agent_settled`.
