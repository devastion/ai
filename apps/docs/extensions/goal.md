# @devastion/goal

`/goal` keeps the agent working toward an objective across turns, inside one run, until the model reports it met or
blocked, a limit stops it, or the user pauses it. Compiled into the agents that list `goal` in
`apps/agents/agent.config.ts`.

- Entry: `src/index.ts`; the state machine as pure functions: `src/state.ts`.
- Options: `src/config.ts`, key `goal` in `extensions.json`: `enabled` (default `true`; when `false` there is no `/goal`
  and no goal tools, takes effect on `/reload`), `maxAutoTurns` (default `25`) and `noProgressTurns` (default `3`).

## Commands

- `/goal [--tokens <n>[k|m]] <objective>` starts a goal. The objective is at most 4,000 characters; write a longer one
  to a file and refer to the file. Replacing an unfinished goal asks first. The objective is sent as a user message, as
  a follow-up while the agent is busy.
- `/goal` notifies the objective, status, automatic turns and tokens.
- `/goal pause` stops the continuation: the current response finishes, then the run settles.
- `/goal resume` resets the counters and sends a continuation as a user message.
- `/goal clear` removes the goal.

Only the user starts a goal. The model has no tool to create one.

## Tools

The model gets two tools. Each returns an error when no goal is active.

- `goal_complete { summary }`: the summary is the evidence that every part of the objective is met. The goal ends as
  complete.
- `goal_blocked { reason }`: what blocks progress and what the user must do. The goal ends as blocked.

## How a goal continues

When a run finishes normally, with nothing queued and the goal tools active, the goal adds a hidden `goal-continue`
message (the objective, the counters and instructions to call one of the tools or keep working) and asks Pi for one more
request in the same run. Only the newest `goal-continue` message stays in the model's context. Plan mode narrows the
tools, so a goal does not continue while plan mode is on; it waits until plan mode ends.

## Stops

- `goal_complete` → complete; `goal_blocked` → blocked. Both notify.
- Token budget (`--tokens`) reached → limited. Tokens are the input and output tokens of each assistant reply, summed.
- `maxAutoTurns` automatic continuations → paused, with a notice.
- `noProgressTurns` consecutive replies that have no tool call and repeat the previous reply (after normalising case,
  whitespace and Unicode form) → paused. With the default of 3, the fourth identical reply pauses the goal.
- Esc (aborted run) → paused, with the notice `Goal paused (/goal resume)`.
- An error outcome → paused, with the error in the notice.

A user message typed during a goal keeps it active and resets the automatic-turn and no-progress counters.

## State and status

The goal is kept in `goal` entries of the session; the latest entry on the branch wins. So it survives `/reload` and
resume, and follows `/tree` and `/fork`. A new session has no goal. Nothing is written to user directories.

The status line shows `goal · 3/25 turns · 41k/200k tokens` while the goal is active, and `goal paused` when it is
paused. It is cleared when no goal is active or the goal ended.

<!--@include: ../.vitepress/options/goal.md-->
