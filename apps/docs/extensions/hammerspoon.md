# @devastion/hammerspoon

Reports the agent's **Agent state** to the Pi Spoon in [Hammerspoon 2](https://www.hammerspoon.org/2/), which lists
running agents in the menu bar, focuses one on click, and keeps the Mac from idle-sleeping while any agent works or
waits. Compiled into the agents that list `hammerspoon` in `apps/agents/agent.config.ts`. The Spoon is an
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

## The Spoon

`integrations/hammerspoon/Pi.spoon2` (workspace package `@devastion/hammerspoon-spoon`), written in TypeScript
(`init.ts`). Hammerspoon loads the compiled `init.js`; it and `init.d.ts` are committed, and `vp run check` fails when
they are stale.

Load it from the working tree in your Hammerspoon 2 `init.js`:

```js
hs.ipc.start(); // hs2 needs the IPC broker

hs.spoons.use('Pi', {
  path: '/path/to/this/repo/integrations/hammerspoon/Pi.spoon2',
  config: { features: { focus: true, awake: true } },
  start: true,
});
```

| Setting             | Default                     | Meaning                                                                      |
| ------------------- | --------------------------- | ---------------------------------------------------------------------------- |
| `features.focus`    | `true`                      | The menu bar item                                                            |
| `features.awake`    | `true`                      | Prevent system idle sleep (`hs.power.preventSleep("systemIdle")`)            |
| `terminals`         | `["com.mitchellh.ghostty"]` | Bundle ids; focusing activates the first one running                         |
| `awakeCapMinutes`   | `120`                       | The longest one awake period lasts; it renews once no agent is active        |
| `staleAfterMinutes` | `30`                        | An agent not heard from for this long is dropped (a crashed Pi, for example) |

- **Menu bar**: `π` with the most urgent state (`!` waiting, `…` working, `✓` done, `·` idle), hidden when no agent
  runs. The menu lists each agent (folder and state), waiting first. Choosing one activates the terminal and, in tmux,
  runs `tmux -S <socket> switch-client -t <pane>`; a _done_ agent becomes _idle_ (seen).
- **Awake**: while any agent is _working_ or _waiting_, until the cap. The display still sleeps and locks as usual.
- **Hotkeys**: one action, `focusWaiting` (the agent waiting longest, else the one done last), exported as `bindings`,
  so Hammerspoon's generic `bindHotkeys()` binds it: `hotkeys: { focusWaiting: [['cmd', 'alt'], 'p'] }` in `use()`.
  The Spoon suggests no `defaultHotkeys`. An action name the Spoon does not have throws
  (an older config's `clip` or `ocr`, for example). `hs.spoons.Pi.focus(id)` stays a method.
- Settings it does not know (such as an older config's `clip`, `ocr` or `inboxDir`) are ignored, with one warning in
  the Hammerspoon console.
- `done` and `idle` agents send no heartbeat, so they leave the menu after `staleAfterMinutes`.

The PiPilot Spoon, which runs its own `pi --mode rpc` processes from a hotkey, is documented in
[PiPilot](../integrations/pipilot.md).

### Changing the Spoon

Before changing it, read the `hammerspoon2-spoons` skill (`.agents/skills/hammerspoon2-spoons/SKILL.md`).

1. Edit `Pi.spoon2/init.ts`, then `node integrations/hammerspoon/scripts/build.ts` and reload Hammerspoon.
2. After updating Hammerspoon 2, refresh the vendored types with `node integrations/hammerspoon/scripts/update-types.ts`
   (it finds the app with Spotlight; `--app <path>` overrides) and rebuild.

<!--@include: ../.vitepress/options/hammerspoon.md-->
