# @devastion/answer

The `/answer` command: the questions the last assistant reply asks are put to the user one by one, and the answers go
back to the model as a user message. It is the reverse of the [question](./question) tool: there the model asks through
a tool and gets the answers as the tool result; here it asked in prose.

Compiled into the agents that list `answer` in `apps/agents/agent.config.ts`.

- Entry: `src/index.ts`; the extraction prompt, the JSON parsing and the answers message: `src/extract.ts`.
- Options: `src/config.ts`, key `answer` in `extensions.json`: `enabled` (default `true`; a disabled command is not
  registered, takes effect on `/reload`) and `model` (default `""`).

## The command

`/answer` takes no arguments and works on the last assistant message of the current branch:

1. The reply must have finished normally (`stopReason` `stop`) and contain text. Otherwise it notifies
   `No finished reply to answer.` and stops; a reply cut off mid-stream is never read.
2. One model call (`complete`, no tools) returns the questions as JSON. While it runs the status line says
   `Reading questions…`. The model is the `model` option (`provider/id`), or the session's current model when the option
   is empty. An unknown model, or one without credentials, is an error that names `answer.model` and the value.
   Questions in a fenced block, or JSON wrapped in prose, are still read. A reply without JSON is an error naming the
   extraction model; a reply with no questions notifies `The last reply asks no questions.`
3. A wizard asks one step per question. A question with suggested options is a select with `Other (write your own answer)`
   after them; one without is a text input. The question's context is shown under it. Cancelling the wizard sends nothing.
4. The answers go back as one user message, one block per question, with a blank line between:

   ```
   My answers to your questions:

   Q: Which port should I use?
   A: 8080

   Q: Keep logs?
   A: (no answer)
   ```

   While the agent is busy the message is queued as a follow-up instead.

Without a UI (print and JSON mode, any run without an interactive session) the command says it needs the interactive UI.

The wizard comes from the [UI kit](../development/ui), so it works in the terminal and over RPC.

<!--@include: ../.vitepress/options/answer.md-->
