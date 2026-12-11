# Spec: `goal` extension (`/goal`)

Decided in the grilling session (Q2, Q5–Q7, Q17, Q18). Ideas from narumiruna `packages/pi-goal` (MIT) and mitsuhiko
`extensions/goal.ts` (Apache-2.0); no code or prompt text copied.

## What

A first-party extension `packages/goal`: the user sets a **Goal** and the agent keeps working toward it across turns,
inside one run, until the model reports it met or blocked, a limit stops it, or the user pauses it.

## Behaviour

- **Commands** (`/goal` with argument completions `pause`, `resume`, `clear`):
  - `/goal [--tokens <n>[k|m]] <objective>`: starts a goal (objective ≤ 4,000 characters, else an error suggesting a
    file reference). Replacing an unfinished goal asks a kit `confirm`. Sends the objective as a user message
    (follow-up while busy).
  - `/goal`: notifies the goal's objective, status, automatic turns and tokens.
  - `/goal pause`: stops continuing (the current run finishes its current response). `/goal resume`: resets the
    counters and sends a continuation as a user message. `/goal clear`: removes the goal.
- **Only the user starts a goal**; there is no tool for the model to create one.
- **Tools** (always registered; return an error result when no goal is active):
  - `goal_complete { summary }`: the summary is the evidence that every part of the objective is met.
  - `goal_blocked { reason }`: what blocks progress and what the user must do.
- **Continuing**: on `agent_before_settle`, when a goal is active, the run completed normally, nothing is pending,
  and `goal_complete` is among the active tools (so **Plan mode**, which narrows the tools, pauses it), return a hidden
  `goal-continue` custom message (objective, counters, budget, instructions to call `goal_complete` or `goal_blocked`
  or keep working) plus the updated state, with `continue: true`. The run does not settle in between, so notify,
  tmux and Hammerspoon see one finished run. Only the newest `goal-continue` message stays in the model's context.
- **Stops**:
  - `goal_complete` → *complete*; `goal_blocked` → *blocked*; both notify.
  - Token budget (`--tokens`) reached → *limited*.
  - `maxAutoTurns` automatic continuations → *paused* with a notice.
  - A reply with no tool call whose normalised text repeats the previous reply's, `noProgressTurns` times in a row
    → *paused* (with the default 3: four identical replies).
  - Esc (aborted run) → *paused*, notice "Goal paused (/goal resume)".
  - Error outcome → *paused* with the error in the notice.
- **User messages** during a goal keep it active and reset the automatic-turn and no-progress counters.
- **State**: hidden `goal` session entries (the latest on the branch wins), so it survives reload and resume and
  follows `/tree` and `/fork`.
- **Status**: `ctx.ui.setStatus('goal', …)` e.g. `goal · 3/25 turns · 41k/200k tokens`, `goal paused`, cleared when no
  goal is active or the goal ended.

## Options (`extensions.json` key `goal`)

| Option | Default | Description |
| --- | --- | --- |
| `enabled` | `true` | Whether `/goal` and the goal tools are registered (takes effect on `/reload`). |
| `maxAutoTurns` | `25` | Automatic continuations before the goal pauses for review. |
| `noProgressTurns` | `3` | Consecutive identical replies without tool calls before the goal pauses. |

The limits only stop work; none can weaken the gate, so none is tighten-only.

## Acceptance criteria

1. `/goal fix the tests` with a model that answers text twice and then calls `goal_complete` runs three model
   responses in one run, then stops; `agent_settled` fires once.
2. Four identical tool-free replies (three repeats) pause the goal after the fourth.
3. `maxAutoTurns: 2` pauses after two continuations.
4. Esc during a goal pauses it; `/goal resume` continues.
5. With `--tokens 1k`, the goal stops as *limited* once usage passes 1,000 tokens.
6. In plan mode, a goal does not continue.
7. A goal survives `/reload` and is absent in a `/new` session.

## Out of scope

`goal_wait`, quota retries, a settings menu, an event-bus API, a model-callable `create_goal`.
