# @devastion/session-name

Names unnamed sessions: after the second prompt, a model gives the session a short kebab-case name such as
`fix-login-redirect`, which the [statusline](./statusline) shows and `/resume` lists instead of the first message. A
name set with `/name` or `--name` always wins.

Compiled into the agents that list `session-name` in `apps/agents/agent.config.ts`.

- Entry: `src/index.ts`; the prompt, what the model sees and the name cleanup: `src/naming.ts`.
- Options: `src/config.ts`, key `session-name` in `extensions.json`: `enabled` (default `true`; when disabled nothing
  is named and the command is not registered, takes effect on `/reload`), `afterRuns` (default `2`) and `model`
  (default `""`).

## When a session is named

After a run settles, the extension names the session when all of these hold:

- the session is interactive (the TUI); print, JSON and RPC runs never spend a request on a name;
- the run was not aborted;
- the session has no name;
- the current branch holds at least `afterRuns` user prompts. Prompts are counted on the branch, not since start-up,
  so a resumed session that already has two prompts is named after its next run;
- no naming attempt was made yet in this session. A failed attempt is not repeated on its own: `/session-name`
  retries.

A new run while the request is still out cancels it, and the next settled run tries again.

## The request

One model call (`complete`, no tools, at most 60 output tokens, 15 s timeout) on the `model` option (`provider/id`), or
the session's current model when the option is empty. The model sees only the text of the branch's first user prompt
and the latest assistant answer, each cut at 2000 characters: no tool calls, tool output or thinking. No name is asked
for when the latest answer did not finish normally (`stopReason` `stop` or `length`).

The reply's first line becomes the name: accents removed, lowercase, every run of other characters turned into `-`,
at most 50 characters. The name is set only if the session, its latest message and its unnamed state are unchanged
since the request went out, so a reply that arrives after `/name`, `/new` or another prompt is dropped.

An unknown model, one without credentials, a failed or timed-out request, or an empty name notifies a warning that
says why and points to `/session-name` and `/name`.

## The command

`/session-name` asks for a name now, whatever the prompt count. In a named session it says the name and points to
`/name`; while a request is out it says so; with no finished answer yet it says there is nothing to name from.

Ported from [`@spences10/pi-session-name`](https://github.com/spences10/my-pi/tree/main/packages/pi-session-name) 0.1.1
(MIT, Scott Spence): the prompt, the excerpt and the cleanup are its own. Added here: `afterRuns`, the `model` option,
and counting prompts on the branch instead of naming after the first run.

<!--@include: ../.vitepress/options/session-name.md-->
