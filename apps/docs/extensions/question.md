# @devastion/question

The `question` tool: the model asks the user one or more structured questions and gets the answers as the tool result,
in the same turn. Compiled into the agents that list `question` in `apps/agents/agent.config.ts`.

- Entry: `src/index.ts`; the dialogs and the result text: `src/ask.ts`.
- Options: `src/config.ts`, key `question` in `extensions.json`: `enabled` (default `true`; a disabled tool is not
  registered, takes effect on `/reload`).

## The tool

The one parameter, `questions`, holds one question or several; each has:

| Field        | Meaning                                                                   |
| ------------ | ------------------------------------------------------------------------- |
| `prompt`     | The question.                                                             |
| `options`    | The choices. Without them the user types a free-text answer.              |
| `multiple`   | Several options may be selected (default `false`).                        |
| `allowOther` | The user may write their own answer next to the options (default `true`). |
| `label`      | The question's tab when there are several (default `Q1`, `Q2`, …).        |

Several questions share one dialog, a tab each and a last tab to review and submit.

The result's `details` is one of `{ answer }`, `{ answers }`, `{ replies }` (one `{ answer }` or `{ answers }` per
question, when there are several), `{ declined: true }` or `{ noUser: true }`; the text the model reads says the same:

- Answer: `User selected: …` or `User wrote: …`; several options: `User selected:` and one `- …` line each.
- Several questions: each answer under its number and prompt (`1. Which database?`).
- Cancelled: `The user declined to answer. Continue without the answer.`
- No user (`ctx.hasUI` is false: print and JSON mode, and any run without an interactive session): `No user available to
  answer. Proceed on your best assumption and state it in your reply.`

The dialogs come from the [UI kit](../development/ui), so they work in the terminal and over RPC. A **Subagent** has no user: the
Subagent extension leaves `question` out of its tools.

Plan mode (`@devastion/plan-mode`) keeps `question` available while it limits the tools to read-only ones.

When a user is available, the dialog emits `user:blocked` on `pi.events` with `{ source: "question", summary }` (the
prompt, or the number of questions) before it waits; `@devastion/notify` turns it into a notification.

<!--@include: ../.vitepress/options/question.md-->
