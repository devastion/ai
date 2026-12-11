# Spec: `answer` extension (`/answer`)

Decided in the grilling session (Q2, Q5, Q7, Q14). Ideas from mitsuhiko `extensions/answer.ts` (Apache-2.0) and Pi
`examples/extensions/qna.ts` (MIT); no code copied.

## What

A first-party extension `packages/answer` with one **Command**, `/answer`: it reads the last assistant reply on the
current branch, has a model pull out the questions it asks the user, asks them one by one in the UI kit's wizard, and
sends the answers back as an ordinary user message. It is the reverse of the `question` **Tool** (there the model asks
through a tool; here the model asked in prose).

## Behaviour

1. Last reply: the last `assistant` message on `ctx.sessionManager.getBranch()`. If it did not finish normally
   (`stopReason` not `stop`) or has no text: notify "No finished reply to answer." and stop.
2. Extraction: one `ctx.modelRegistry.complete(model, { systemPrompt, messages: [reply text] }, { signal })` call.
   The model replies with JSON `{ "questions": [{ "question": string, "context"?: string, "options"?: string[] }] }`.
   While it runs, `ctx.ui.setStatus('answer', 'Reading questions…')`, cleared afterwards.
3. Model: option `model` (`"provider/id"`); empty means the session's current model. An unknown or unauthenticated
   model is an error naming the option and the value.
4. No questions: notify "The last reply asks no questions." Invalid JSON: notify an error that names the extraction model.
5. Asking: `dialogs.wizard` with one step per question: `select` with `other` when `options` are given, else `input`.
   The question's `context` goes in the step prompt. Cancel sends nothing.
6. Sending: `pi.sendUserMessage(text)`, or `{ deliverAs: 'followUp' }` while the agent is busy, with
   ```
   My answers to your questions:

   Q: <question>
   A: <answer or (no answer)>
   ```
   one block per question, blank line between.
7. Without a UI: notify that `/answer` needs the interactive UI.

## Options (`extensions.json` key `answer`)

| Option | Default | Description |
| --- | --- | --- |
| `enabled` | `true` | Whether `/answer` is registered (takes effect on `/reload`). |
| `model` | `""` | Model that extracts the questions, as `provider/id`; empty uses the session's current model. |

## Acceptance criteria

1. A reply asking two questions yields a two-step wizard; answering both sends one user message in the format above.
2. A question with suggested options shows them plus "Other".
3. Cancelling the wizard sends nothing.
4. `model: "anthropic/nope"` fails with a message naming `answer.model` and `anthropic/nope`.
5. A reply with a fenced ```json block, or prose around the JSON, still parses.

## Out of scope

A keyboard shortcut, editing answers in the main editor, answering anything but the last reply.
