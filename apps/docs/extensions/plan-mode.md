# @devastion/plan-mode

`/plan` puts the agent in a read-only mode in which it produces a numbered plan. When the user approves the plan, normal
tools return and the agent starts on the steps. Compiled into the agents that list `plan-mode` in
`apps/agents/agent.config.ts`.

- Entry: `src/index.ts`. The shell allowlist: `src/commands.ts`; reading the plan out of a message: `src/steps.ts`.
- Options: `src/config.ts`, key `plan-mode` in `extensions.json`: `enabled` (default `true`; when `false` there is no
  `/plan` and no `--plan`, takes effect on `/reload`).

## How it works

- `/plan` toggles plan mode (status `⏸ plan` while it is on); `--plan` starts in it. `/plan <prompt>` turns plan mode
  on (or keeps it on) and sends `<prompt>` as the user's message. Without a UI `/plan` only says it
  needs interactive mode; `--plan` still works in print mode (there is no approval step there).
- Plan mode limits the active tools to `read`, `bash`, `grep`, `find`, `ls` and `question` (when `@devastion/question`
  is loaded), and `bash` runs only commands on a read-only allowlist (`ls`, `cat`, `rg`, `git log`, …; no command
  substitution, no redirect to a file, no flag that writes or runs a program). Anything else is refused with a reason
  that tells the model to put the change in the plan. This is independent of the safety gate, which still checks every
  call.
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
