# @devastion/question

The `question` tool: the model asks the user a structured question and gets the answer as the tool result, in the same
turn. Compiled into the agents that list `question` in `apps/agents/agent.config.ts`.

- Entry: `src/index.ts`; the dialogs and the result text: `src/ask.ts`.
- Options: `src/config.ts`, key `question` in `extensions.json`: `enabled` (default `true`; a disabled tool is not
  registered, takes effect on `/reload`).

## The tool

| Parameter    | Meaning                                                                   |
| ------------ | ------------------------------------------------------------------------- |
| `prompt`     | The question.                                                             |
| `options`    | The choices. Without them the user types a free-text answer.              |
| `multiple`   | Several options may be selected (default `false`).                        |
| `allowOther` | The user may write their own answer next to the options (default `true`). |

The result's `details` is one of `{ answer }`, `{ answers }`, `{ declined: true }` or `{ noUser: true }`; the text the
model reads says the same:

- Answer: `User selected: …` or `User wrote: …`; several options: `User selected:` and one `- …` line each.
- Cancelled: `The user declined to answer. Continue without the answer.`
- No user (`ctx.hasUI` is false: print and JSON mode, and any run without an interactive session): `No user available to
  answer. Proceed on your best assumption and state it in your reply.`

The dialogs are Pi's `select` and `input`, so they work in the terminal and over RPC. A **Subagent** has no user: the
Subagent extension leaves `question` out of its tools.

Plan mode (`@devastion/plan-mode`) keeps `question` available while it limits the tools to read-only ones.

When a user is available, the tool emits `user:blocked` on `pi.events` with `{ source: "question", summary }` (the prompt)
before it shows the dialog; `@devastion/notify` turns it into a notification.

<!--@include: ../.vitepress/options/question.md-->
