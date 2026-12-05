# notify

Tells you when pi needs you: a run finished, was stopped or failed, or a dialog is waiting for an
answer. It notifies only when you are likely not watching, and it never sends prompt or code
content anywhere without your opt-in. TUI only: in print, JSON and RPC mode the extension does
nothing (pi gives the factory no mode, so it registers its handlers and ignores them until
`session_start` reports `mode === 'tui'`).

## Events

| Kind            | Trigger                                                                                  | Default |
| --------------- | ---------------------------------------------------------------------------------------- | ------- |
| `done`          | `agent_settled`, not aborted, last assistant message did not stop with `error`           | on      |
| `aborted`       | `agent_settled` with `aborted: true`                                                     | off     |
| `error`         | `agent_settled` where the last assistant message on the branch has `stopReason: "error"` | on      |
| `waiting`       | `ui_prompt_start` still open after `promptDelayMs`; `ui_prompt_end` cancels it           | on      |
| `subagent-done` | **Not wired.** Kept in the config and types so the key is stable; nothing emits it       | off     |

## Suppression

First match wins: (1) `/notify off` or muted; (2) kind disabled in config; (3) run shorter than
`minDurationSec` (`done`, `aborted`, `error`); (4) terminal focused (`onlyWhenUnfocused`);
(5) same kind sent within `rateLimitSec`.

## Channels

Every notification goes to every enabled channel. A failing channel stays silent and does not
block the others.

### Terminal

`terminal: auto` picks from the environment:

| Sequence | Chosen when                                                        | Terminals                                  |
| -------- | ------------------------------------------------------------------ | ------------------------------------------ |
| `osc99`  | `KITTY_WINDOW_ID` set                                              | kitty                                      |
| `osc9`   | `TERM_PROGRAM` is `iTerm.app`, `WezTerm`, `ghostty`, or `WT_SESSION` | iTerm2, WezTerm, Ghostty, Windows Terminal |
| `osc777` | `TERM` starts with `foot`                                          | foot, urxvt, Ghostty                       |
| `bell`   | anything else                                                      | any terminal                               |

Set `terminal` to `osc9`, `osc777`, `osc99`, `bell` or `off` to override. Control characters
(C0, DEL and C1) and `;` are removed from title and body, and the body is cut to 200 characters.
The bytes go out through pi-tui's `terminal.write`, never straight to stdout.

**tmux.** Inside tmux the sequence is wrapped for DCS passthrough. That works only with
`set -g allow-passthrough on` in `tmux.conf`. This extension does not change tmux settings. A
plain bell needs no passthrough.

### Desktop

`desktop: auto` is on unless `SSH_CONNECTION` or `SSH_TTY` is set (over SSH the notification would
appear on the remote machine). macOS uses `terminal-notifier` when it is installed and
`TERM_PROGRAM` is ghostty, iTerm.app, WezTerm, Apple_Terminal or vscode: clicking the notification
activates that app and, inside tmux, selects pi's pane (`TMUX_PANE` must match `%<digits>`). Without
`terminal-notifier` it falls back to `osascript`, whose notifications cannot be clicked through to
the terminal. Other macOS terminals also use `osascript`. Linux uses `notify-send`; other platforms
have no desktop channel. Title and body are separate arguments and nothing is interpolated into a
script. The only shell string is the tmux `-execute` command, built from a validated pane id and a
quoted socket path. If the binary is missing, the channel is off for the rest of the
session (`pi.exec` reports a missing binary as `code: 1` with `ENOENT` in `stderr`).

### Push (ntfy)

Off unless `ntfy.url` is set. Only `https://` URLs are accepted, plus `http://localhost` and
`http://127.0.0.1`. The request is a `POST` with a 5 s timeout and the headers `Title` (RFC 2047
encoded when it is not plain ASCII), `Tags: <kind>` and, when the `NOTIFY_NTFY_TOKEN` environment
variable is set, `Authorization: Bearer <token>`. The token is never read from the config file.
Redirects are not followed; a redirect response is reported as rejected, not as delivery.

The body is the event line only (`Done in 3m 05s`). `ntfy.includeSummary: true` adds the first line
of the last assistant message, which can hold project or code text. A `waiting` push says what
kind of dialog it is (`a confirmation`), never its title, because a guard prompt title can carry
the command it asks about; terminal and desktop notifications do show the title.

## Focus detection

The extension asks the terminal for focus reports (`\e[?1004h`) and reads `\e[I` / `\e[O` through
`ctx.ui.onTerminalInput`. Checked against pi-tui 1.7.0:

- `StdinBuffer` delivers a complete CSI sequence, so each report arrives as one string.
- **Regular mode** never enables mode 1004, so the extension enables it on `session_start` and
  disables it on `session_shutdown`. Focus starts as `unknown`, which counts as not focused, so
  terminals without focus reporting still get notified.
- **Fullscreen mode** enables mode 1004 itself, but its viewport listener (registered first)
  consumes both reports before an extension listener runs. Focus stays `unknown` there, so only the
  short-run rule filters notifications. Raise `minDurationSec` if that bothers you.
- The terminal handle comes from a zero-line widget below the editor
  (`ctx.ui.setWidget('notify:terminal', factory, { placement: 'belowEditor' })`): the factory
  receives the TUI. Below the editor pi adds no spacer for an empty widget.
- If pi exits without a clean shutdown, a terminal may keep sending `^[[I` / `^[[O` to the shell.
  `printf '\e[?1004l'` turns it off.

**tmux.** Inside tmux, focus reports need `set -g focus-events on`.

## Configuration

`<agent dir>/notify.json` (global only; the directory is `getAgentDir()`). A bad value falls back
to its default with one `notify` warning that names the key; startup never fails.

```json
{
  "events": { "done": true, "aborted": false, "error": true, "waiting": true, "subagent-done": false },
  "minDurationSec": 15,
  "promptDelayMs": 3000,
  "rateLimitSec": 10,
  "onlyWhenUnfocused": true,
  "terminal": "auto",
  "desktop": "auto",
  "ntfy": { "url": "", "includeSummary": false }
}
```

`terminal`: `auto` | `osc9` | `osc777` | `osc99` | `bell` | `off`. `desktop`: `auto` | `on` | `off`.
`onlyWhenUnfocused: false` also stops the extension from enabling focus reporting.

## Commands

| Command                  | Behaviour                                                                                   |
| ------------------------ | ------------------------------------------------------------------------------------------- |
| `/notify`                | State: channels (with the sequence `auto` picked), events on, mute, focus state; enabled `subagent-done` is marked not wired |
| `/notify test`           | Attempts each enabled channel and reports its result; skips rules 3–5, still obeys 1 and 2 |
| `/notify off` / `on`     | Disable or enable for this session. Not persisted                                           |
| `/notify mute <minutes>` | Suppress everything for 1–480 minutes. `/notify mute 0` unmutes                             |

Tests are suppressed when the notifier is inactive. Results show whether a terminal write was
attempted or the terminal was unavailable, whether a desktop command succeeded, or whether ntfy
accepted the request. They do not confirm that a notification was displayed or delivered. The
results never include the ntfy URL, token or response body.

## Lifecycle and verification (1.7.0)

Each session start tears down the previous terminal link and pending prompt timers before loading
configuration. A later start or shutdown invalidates an outstanding configuration load, so its
result cannot reactivate notifications or install listeners. Shutdown removes focus tracking and
pending prompt timers. Session mute, enablement and rate-limit state are otherwise unchanged.

The automated tests use fake pi contexts, terminal input and clocks; they do not prove terminal,
OS notification, tmux, SSH or push delivery behavior in a real session.

## VERIFY items (1.7.0)

Resolved, with the code that records them:

- `agent_settled` payload is `{ aborted }`: `src/index.ts`.
- Assistant `stopReason` of `error`: `src/run.ts`.
- `ui_prompt_start` / `ui_prompt_end` payload is `{ reason, kind, title? }`; there is no
  `blockedKind` in the event (it is a dialog option): `src/prompts.ts`.
- `ctx.ui.onTerminalInput` exists; focus reports arrive whole; mode 1004 handling per TUI mode:
  `src/focus.ts`, `src/terminal-link.ts`.
- Raw terminal write through the TUI handle from a widget factory: `src/terminal-link.ts`.
- `pi.exec` reports a missing binary as `code: 1` and `ENOENT` in `stderr`: `src/channels/desktop.ts`.

Still open:

- **`subagent-done`.** The pi-subagents event name and payload are unverified, so the kind is not
  wired. It stays off. Wire it in `src/index.ts` once the `subagents:*` payload is known.
- Manual checks in a real session (none were run): the macOS/iTerm2/WezTerm/Ghostty 20-second task
  with another app in front; a focused terminal staying silent; an unanswered guard prompt;
  tmux with `allow-passthrough on`; SSH; a phone subscribed to the ntfy topic; `/reload` showing no
  diagnostics; that the zero-line widget leaves the layout unchanged.
