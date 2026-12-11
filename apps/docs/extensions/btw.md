# @devastion/btw

The `/btw` commands: a side question is answered in a panel over the conversation, from the session's history, without
being added to it. The main agent can keep working while the panel is open.

Compiled into the agents that list `btw` in `apps/agents/agent.config.ts`.

- Entry: `src/index.ts`; the transcript, the thread and the request: `src/thread.ts`; the model call: `src/ask.ts`.
- Options: `src/config.ts`, key `btw` in `extensions.json`: `enabled` (default `true`; a disabled extension registers no
  commands, takes effect on `/reload`).

## The commands

- `/btw [question]` opens the panel with the current thread. With a question it asks that question straight away.
- `/btw:new [question]` starts a fresh thread, then acts as `/btw`. The old thread stays in the session history.
- `/btw:inject` summarises the thread with the session's current model and sends the summary to the main conversation
  as a user message starting `Summary of my side questions:`. While the agent is busy the message is queued as a
  follow-up. The thread is then reset. An empty thread only notifies `No side questions to hand back.`

Without a UI (print and JSON mode) `/btw` and `/btw:new` notify that they need the interactive UI.

## The panel

An overlay at the top centre, 80% wide: the thread (newest at the bottom), a one-line input and key hints.

- Enter asks the question. One reply runs at a time: while one runs, Enter does nothing and the hint says a reply is
  running.
- Esc during a reply stops it and keeps the partial answer in the thread. Esc otherwise closes the panel.
- PgUp and PgDn scroll the thread.

Opening the panel is not a **User wait**: the agent is not waiting on the user, so the session shows no _waiting_ state.

## What the model sees

Each side question is one streaming call to the session's current model, with no tools. The request holds a system
prompt (answer a side question briefly; no tools, no file changes), then the main conversation of the current branch as
a text transcript, then the earlier side questions and answers of the thread, then the new question.

The transcript writes tool calls as `Tool call <name>: <arguments>` and results as `Tool result <name>: <text>`, each
result capped. When the transcript is over budget the oldest messages are dropped; a single oversized message is cut
short rather than dropped.

## Thread and cost

The thread is stored as `btw-entry` and `btw-reset` session entries, hidden from the model. It is the entries after the
last reset on the current branch, so it follows `/tree`, `/fork` and resume. A stopped answer is saved with its partial
text; a failed call shows the error and saves nothing.

Each call's usage is recorded with `pi.appendUsage` as kind `btw`, so the session totals and the footer include it.

<!--@include: ../.vitepress/options/btw.md-->
