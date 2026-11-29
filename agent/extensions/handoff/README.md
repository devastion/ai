# handoff

Carries your work into a fresh session. `/handoff [focus]` asks the `handoff-writer` subagent for a
brief of the current conversation, lets you edit it, then opens a new session seeded with it. The new
session keeps a link to the old one. TUI only, and only while the agent is idle.

## Command

| Command           | Effect                                                                           |
| ----------------- | -------------------------------------------------------------------------------- |
| `/handoff`        | Brief of the whole session.                                                      |
| `/handoff <text>` | Same, with `<text>` as the focus. The session is named `handoff: <first 40 chars>`. |

Press Esc while the brief is being written to cancel. An empty or cancelled edit starts nothing.

## Flow

1. The conversation (plus compaction summaries and the files read or modified) is serialised and cut
   to `maxInputTokens`.
2. The extension asks `handoff-writer` for a brief through the pi-subagents bus. If pi-subagents does
   not answer, the command reports an error and does nothing.
3. With `review` on, the brief opens in an editor first.
4. A new session starts with a `handoff:from` entry (parent session file and focus). The brief is
   put in the editor, or sent as a user message when `autoSend` is on.

## Config

`~/.config/pi/agent/handoff.json` (see `configPath()` in `src/config.ts`). An invalid value falls
back to its default and shows a warning.

| Key              | Default   | Meaning                                                       |
| ---------------- | --------- | ------------------------------------------------------------- |
| `review`         | `true`    | Edit the brief before the new session starts.                 |
| `autoSend`       | `false`   | Send the seed as a user message instead of filling the editor. |
| `maxInputTokens` | `100000`  | Estimated tokens (characters / 4) of conversation sent.       |
| `timeoutMs`      | `120000`  | Time to wait for the writer.                                  |

## Files

| File                | Role                                                  |
| ------------------- | ----------------------------------------------------- |
| `src/index.ts`      | Command, session switch, Esc cancel.                  |
| `src/input.ts`      | Builds the writer input from the session branch.      |
| `src/prompt.ts`     | Writer prompt, seed and user message.                 |
| `src/generate.ts`   | Subagent bus runner with timeout and cancel.          |
| `src/config.ts`     | Config loading and validation.                        |

Run the tests with `pnpm exec vitest run agent/extensions/handoff`.
