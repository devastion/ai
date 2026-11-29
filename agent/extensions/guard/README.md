# guard

A pi extension that asks or blocks before risky tool calls. Policy is `deny` > `ask` > `allow`.
Config: `<agent dir>/guard.json` (global) and `.pi/guard.json` (project, trusted projects only;
it can only tighten policy).

Commands: `/guard`, `/guard rules`, `/guard log [n]`, `/guard reload`, `/guard pause <minutes>`
(needs confirmation, `ask` only, never `deny`), `/guard resume`.

**guard is not a sandbox.** It prevents accidents and catches common risky patterns. A model or
a user who wants to get around it can.

## Known limits

- **Non-goals (spec §2):** no process, network or file-system isolation; no semantic analysis of
  scripts a command runs; no protection against another extension or a tool not named in
  `toolKinds`.
- **False positive (case 15):** `grep -r "rm -rf" src/` asks, because matching is on the command
  text, including quoted arguments.
- **Heredocs and apostrophes:** a heredoc body or an unbalanced quote (`echo it's`) is
  unparsable and asks (`shell.unparsable`) instead of passing.
- **History rewrites are not detected** beyond the listed git rules: `git rebase --onto`,
  `git rebase -i`, `git commit --amend`, `git reflog expire`, `git update-ref` and similar pass.
- **Dangling symlinks:** a path is resolved up to its deepest existing ancestor. A symlink
  created or retargeted between the check and the write is not seen.
- **Allow entries vs compound commands:** a shell allow entry matches one segment. It cannot
  exempt a segment of `a && b`, and never exempts a `deny` rule. Path allow entries only lift
  `ask` rules.
- **Handler order:** handlers run in extension load order (project-local before global). A later
  extension can rewrite input after guard inspected it. Guard re-checks at
  `tool_execution_start`, records `guard:input-changed` and warns, but cannot block there.
- **No-UI runs (print mode, subagents):** every `ask` becomes a `deny` with
  "(no UI to confirm)". Use `allow` entries in the global file for what such runs need.
- **Nested tool calls:** per pi's event types they fire `tool_call` with a `parentToolCallId`;
  this was not exercised against a live pi.
- **`process` tool:** `guard` treats it as a shell tool for `start` and `restart` (the `command`)
  and `send` (the `input` line, checked as a shell command), and allows `logs`, `list` and `stop`.
  Path tokens resolve against the call's `cwd`, but only for `start` and for `restart` with a
  `command` (the `process` extension takes `cwd` from those calls, default the project root, and
  refuses it on every other action). The `cwd` is resolved with `realpath`, as the extension
  does, so a symlink pointing upward cannot hide a secret path. The name is protected: `toolKinds` cannot change
  it. A `restart` without `command` reruns the command stored at `start`, in its stored cwd; that command passed
  `guard` then, so it is not inspected again. (Guard cannot see stored state, and a `tool_call`
  handler in the `process` extension could not be ordered before guard.) `guard` answers
  `guard/support/request/v1` with `guard/support/v1` `{ shellTools: ['process'] }` from a
  listener registered at load; `process` refuses every action without that answer.
- **Unknown tools:** a tool not built in and not in `toolKinds` is allowed.
