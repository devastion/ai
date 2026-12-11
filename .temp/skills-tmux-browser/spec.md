# Spec: tmux and web-browser bundled skills

Decided in the grilling session (Q4, Q19, Q20).

## What

Two new **Bundled resources** under `skills/`, shipped beside every agent that lists `resources`:

- `tmux`: drive interactive programs (REPLs, debuggers, database shells, TUIs) in a private tmux server with
  `send-keys` and `capture-pane`, and tell the user how to watch.
- `web-browser`: drive a local Chrome or Chromium over the DevTools protocol: start, navigate, evaluate JavaScript,
  screenshot, stop.

And one **Safety gate** change: the text a tmux command hands to a shell (`send-keys` keys, the shell command of
`new-session`, `new-window`, `split-window`, `respawn-pane`, `run-shell`) is checked like any other command line.

## Decisions

- Both skills are written from scratch in this repo's skill format. Ideas come from mitsuhiko/agent-stuff
  (`skills/tmux`, `skills/web-browser`); no text or code is copied (their frontmatter licenses are unclear).
- web-browser scripts have no npm dependencies: Node ≥ 22 global `WebSocket` and `fetch`. Chrome is found at the macOS
  application paths or `BROWSER_BIN`. The profile, state and screenshots go under `$TMPDIR` (fallback `/tmp`),
  never `$HOME`.
- tmux uses a private socket under `${TMPDIR:-/tmp}`, never the user's default server.
- Each skill claims a trigger no other bundled resource claims.

## Acceptance criteria

1. `vp run check:resources` passes with both skills.
2. `verify-bin` (build-and-verify) loads both skills from a built agent.
3. A `bash` call `tmux send-keys -t s 'rm -rf /tmp/x' Enter` gets the same **Action** as `rm -rf /tmp/x`.
4. `tmux new-session -d -s s 'git push --force'` gets the same **Action** as `git push --force`.
5. `tmux capture-pane -p -t s` and `tmux kill-session -t s` are unchanged (no inner command).
6. The web-browser scripts run with plain `node` and no `npm install`: `start` → `nav https://example.com` →
   `eval 'document.title'` prints `Example Domain` → `screenshot` prints a PNG path → `stop`.
7. Routing evals are offered to the user for the two new descriptions (they cost money; the user runs them).

## Out of scope

Element picker, device emulation, cookie dismissal, network log watcher, copying the user's Chrome profile.
