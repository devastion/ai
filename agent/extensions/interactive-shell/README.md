# Interactive shell

Run user `!` and `!!` commands with terminal access. Editors, pagers and other common interactive commands are detected; use `!i command` to force interactive execution. Pi's TUI stops until the command exits. Agent Bash tool calls are unchanged.

Set `INTERACTIVE_COMMANDS` to a comma-separated list of additional command prefixes, or `INTERACTIVE_EXCLUDE` to exclude prefixes from automatic detection. Detection is heuristic, not shell parsing: aliases, wrappers and complex shell expressions may not be detected. Use `!i` when needed.

Interactive commands require TUI mode. They are blocked while an SSH session is connected: remote PTY execution is not supported. The SSH extension also applies this restriction when the interactive-shell extension is not loaded. Normal remote commands remain routed through SSH.

Interactive terminal output is not captured in the conversation; only the exit status is reported. The command runs in the working directory supplied by Pi, using `$SHELL` or `/bin/sh`.

Adapted from the [upstream interactive-shell example](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/examples/extensions/interactive-shell.ts).
