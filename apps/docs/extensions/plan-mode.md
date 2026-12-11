# @devastion/plan-mode

`/plan` puts the agent in a read-only mode in which it produces a numbered plan. When the user approves the plan, normal
tools return and the agent starts on the steps. Compiled into the agents that list `plan-mode` in
`apps/agents/agent.config.ts`.

- Entry: `src/index.ts`. The shell allowlist: `src/commands.ts` (words and segments: `src/shell.ts`; `sed` and `awk`
  programs: `src/scripts.ts`); reading the plan out of a message: `src/steps.ts`.
- Options: `src/config.ts`, key `plan-mode` in `extensions.json`: `enabled` (default `true`; when `false` there is no
  `/plan` and no `--plan`, takes effect on `/reload`) and `tools`, the plan-mode tool list (below).
- `tools` is tighten-only (`src/merge.ts`): a project file can only remove tools from the list the user and global
  files give, never add one.

## How it works

- `/plan` toggles plan mode (status `⏸ plan` while it is on); `--plan` starts in it. `/plan <prompt>` turns plan mode
  on (or keeps it on) and sends `<prompt>` as the user's message. Without a UI `/plan` only says it
  needs interactive mode; `--plan` still works in print mode (there is no approval step there).
- Plan mode limits the active tools to the `tools` option. Its default holds only tools that read: `read`, `bash`,
  `grep`, `find`, `ls`, `question`, context-mode's `ctx_search` and `ctx_resume` (so a cut tool result can still be
  searched), `ffgrep`, `fffind`, `outline`, `references`, and pi-web-access's `web_enable`, `web_search`,
  `fetch_content`, `get_search_content` and `source_check`. Names no loaded extension registers are skipped (Pi's
  `setActiveTools` ignores unknown names).
- A call to any tool not on the list is blocked in `tool_call` with a reason that names the allowed tools. Active tools
  alone do not hold: an extension can activate a tool again on a later turn (pi-web-access re-adds `web_enable` in its
  `before_agent_start`).
- `bash` runs only commands on a read-only allowlist (`ls`, `cat`, `rg`, `git log`, …; no command substitution, no
  redirect to a file, no flag that writes or runs a program). Anything else is refused with a reason that tells the
  model to put the change in the plan. This is independent of the safety gate, which still checks every call.
- The command is split into segments at `;`, `|`, `&`, `&&`, `||` and newlines outside quotes, and every segment must
  be read-only. Beyond the plain read-only commands, the allowlist accepts:
  - `cd <path>`;
  - `git` after any leading `-C <dir>` and `-c <key>=<value>` with a plain value (`true`, `false`, `auto`, `cat`, a
    number, …; none for `fsmonitor`), for `status`, `log`, `diff`, `show`, `ls-files`, `ls-tree`, `rev-parse`, `blame`,
    `describe`, `shortlog`, `rev-list`, `grep` (not `-O`), `cat-file`, `for-each-ref`, `merge-base`, `worktree list`,
    `stash list`, bare `tag` and `tag -l`/`--list`, and the listing forms of `branch`, `remote` and `config`;
  - `sed` with `-n` (or `--quiet`), no `-i`/`--in-place` and no `-f`, whose script uses only the
    commands `p`, `=`, `l`, `q`, `d`, `n`, `N`, the hold-space commands, `{}` blocks, `y`, and `s` with flags `g`, `p`,
    `i`, `m` or a number; never `w`, `e`, `r`, `a` or labels;
  - `awk` with only `-F` and `-v` options and a program without `system(`, `>` or `|`;
  - `for VAR in ...; do ...; done` and `while read ...; do ...; done` loops, each body segment checked on its own; since
    a loop sets variables, a body word holding `$` is allowed only for commands with no writing or running flags
    (`cat`, `wc`, `head`, `grep`, `ls`, …), never for `find`, `sort`, `git`, `sed`, `awk` and the like;
  - `xargs` followed by such a command (its stdin supplies arguments, so `xargs find` or `xargs sort` is refused).
- Refused outright: an unquoted `#` comment, a quoted string that spans lines, and `$'…'`/`$"…"` quoting, since the
  allowlist could read them differently from bash; an `awk` program with `@` (gawk's `@include`/`@load`).
- The agent answers with a numbered list under a `Plan:` header. After that answer the user picks one action: approve
  (normal tools return and the agent starts), refine (type feedback; plan mode stays on) or stay in plan mode.
  `/plan` again leaves plan mode without approving.
- State (on/off, the last steps, the tools to restore) is kept in `plan-mode` entries of the session, so `/reload`
  and resume restore it.

## Event `plan:approved`

A public contract with `@devastion/todo`. On approval, plan mode emits `plan:approved` on `pi.events` with the payload
`{ steps: string[] }` (the plan's steps, in order). `@devastion/todo` replaces the open items on its list with them.
Neither package imports the other; with `todo` off the steps stay in the chat.

<!--@include: ../.vitepress/options/plan-mode.md-->
