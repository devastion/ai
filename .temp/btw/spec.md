# Spec: `btw` extension (`/btw`)

Decided in the grilling session (Q2, Q5, Q7, Q8–Q10). Ideas from dbachelder/pi-btw (MIT) and mitsuhiko
`extensions/btw.ts` (Apache-2.0); no code copied.

## What

A first-party extension `packages/btw` for **Side questions**: the user asks about the session without adding to its
context, in a side panel that stays open while the main agent keeps working. Plus a chat view in the **UI kit**, since
packages may not call `ctx.ui.custom` themselves.

## Behaviour

- **Commands**
  - `/btw [question]`: opens the side panel with the current thread; with a question, asks it right away.
  - `/btw:new [question]`: starts a fresh thread (the old one stays in the session history), then as `/btw`.
  - `/btw:inject`: summarises the thread with the current model and sends
    `Summary of my side questions:\n\n<summary>` to the main conversation (`deliverAs: 'followUp'` while busy), then
    starts a fresh thread. An empty thread: notify "No side questions to hand back."
- **Answering**: one streaming call to the session's current model, with no tools. Its input is a system prompt (side
  question, no tools, cannot change files, answer briefly), the main conversation of the current branch as a text
  transcript, earlier side questions and answers of the thread, then the question. Tool calls and results appear in the
  transcript as text, each result capped, oldest turns dropped first beyond a fixed budget. (The transcript is text
  because providers such as Anthropic reject tool-call history in a request that declares no tools.)
- **Panel**: an overlay at the top centre, 80% wide: the thread (newest at the bottom, scrollable with PgUp/PgDn), a
  one-line input, key hints. Enter asks; Esc during a reply stops it and keeps the partial text; Esc otherwise closes.
  One reply at a time. Opening the panel is not a **User wait**.
- **Thread**: hidden session entries `btw-entry` `{ question, answer, model }` and `btw-reset`; the thread is the
  entries after the last reset on the current branch, so it follows `/tree`, `/fork` and resume. A stopped reply is
  saved with its partial text.
- **Cost**: each call's usage is recorded with `pi.appendUsage({ kind: 'btw', … })`, so session totals include it.
- **No UI**: the commands notify that `/btw` needs the interactive UI.

## Options (`extensions.json` key `btw`)

| Option | Default | Description |
| --- | --- | --- |
| `enabled` | `true` | Whether the `/btw` commands are registered (takes effect on `/reload`). |

## Acceptance criteria

1. While the main agent streams, `/btw what is X?` opens the panel and streams an answer; the main run is unaffected
   and its next request contains no side question.
2. A follow-up in the panel sees the earlier side question and answer.
3. After `/reload` (or resume), `/btw` shows the same thread; after `/btw:new` it is empty.
4. `/btw:inject` adds one user message starting `Summary of my side questions:` to the main conversation.
5. A session with tool calls in its history gets an answer (no provider error).
6. Esc during a reply stops it; the partial answer stays in the thread.

## Out of scope

Tools for side questions, a contextless "tangent" mode, per-thread model or thinking overrides, copy, compaction,
saving visible notes, SSH workspaces, shortcuts.
