---
name: tmux
description: 'Drive an interactive terminal program (a Python or Node REPL, gdb or lldb, psql, a TUI) in a private tmux session: send keys, read the screen and wait for output. Use when a command needs a live terminal that the bash tool cannot hold open. Not for dev servers or watchers: the process tool runs those.'
---

# tmux

Every call uses the private server on its own socket, so the user's default tmux server is never touched.

1. Each bash call that uses tmux starts with `SOCK="${TMPDIR:-/tmp}/${PWD##*/}-tmux.sock"`, since shell state may not
   persist between calls. Every tmux command is `tmux -S "$SOCK" …`. Done when no tmux command omits `-S "$SOCK"`.
2. Start a session: `tmux -S "$SOCK" new-session -d -s <slug> -x 200 -y 50`, where `<slug>` names the program. Then
   tell the user the watch command `tmux -S "$SOCK" attach -t <slug>` straight away, and repeat it in the final
   answer. Done when the user has the command.
3. Send literal text with `tmux -S "$SOCK" send-keys -t <slug> -l -- '<text>'`, then send keys such as `Enter` or
   `C-c` in a separate call. Done when the keys are sent, not when the program has answered.
4. Read the screen with `tmux -S "$SOCK" capture-pane -p -J -t <slug> -S -200`. To wait for output, run
   `<this skill's directory>/scripts/wait-for-text.sh -S "$SOCK" -t <slug> -p '<regex>'`; add `-F` to match a
   fixed string. It exits 0 on a match, or 1 after `-T` seconds (default 15) and prints the last screen on stderr.
   Done when the expected output is on screen.
5. Program notes:
   - Python: start with `env PYTHON_BASIC_REPL=1 python3`, so the new REPL's colours and editing do not garble the
     capture.
   - gdb: run `set pagination off` first, or the pager stops the output.
   - macOS: prefer lldb to gdb.
6. Clean up: `tmux -S "$SOCK" kill-session -t <slug>`. When `tmux -S "$SOCK" ls` reports no sessions, run
   `tmux -S "$SOCK" kill-server`. Done when `tmux -S "$SOCK" ls` prints nothing.
7. Commands sent with `send-keys` are checked by the safety gate like any other command: a destructive one asks the
   user first.
