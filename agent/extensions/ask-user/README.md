# ask-user

Pi extension that registers the `ask_user` tool. The model asks the user 1–4 multiple-choice
questions (2–6 options each, optional free text) and gets the answers back.

## Statuses and what the model is told

Every result sets `details` and `structuredContent` to the same `AskUserDetails`
(`status`, `questions[{header, question}]`, `answers[{header, selected, other?, source}]`,
`durationMs`). `isError` is never set; a bad call (validation) throws instead.

| Status | When | Text sent to the model |
| --- | --- | --- |
| `answered` | The user submitted the review screen | One line per question: `<header>: <labels joined by ", ">`, plus `; other: <text>` for typed text (`other: <text>` alone when no label is chosen) |
| `cancelled` | Esc, an abort signal, or any dismissed fallback dialog | `The user dismissed the questions without answering. Do not ask them again this turn. Continue only with reversible work and state the assumptions you make, or stop and summarise what you need.` |
| `timeout` | No answer within `timeoutMs` | `No answer within <n> minutes.` followed by the `unavailable` text below (defaults applied) |
| `unavailable` | No UI, so nobody can answer | Every question has a `default`: the answers with ` (default)` appended, then `No user was available; these are your defaults. State them as assumptions in your reply.` Otherwise: `No user is available to answer. Proceed with the most reasonable assumption for each question, state each assumption explicitly, and avoid irreversible actions that depend on them.` |

For `timeout` and `unavailable`, a question with a `default` gets `source: "default"` and the
default labels; one without gets `source: "none"` and no labels. Answers a user gave have
`source: "user"`.

## Modes

- UI in `tui` mode: an overlay dialog (`src/dialog.ts` over the pure `src/state.ts`).
- UI in another mode (rpc): `select` / `input` dialogs (`src/fallback.ts`). Multi-select repeats
  `select` with a `Done` entry.
- No UI: `unavailable`.

Calls run one at a time through a promise queue, in call order. A failed call does not block the
next one.

## Validation

`execute` rejects bad input with `ask_user: …` errors: question count (1–4), option count (2–6),
header (1–12 characters after trim), empty question, duplicate or empty labels
(case-insensitive), reserved `Other`, more than one `recommended`, a `default` that is not an
option, several defaults without `multiSelect`, and params over 8192 characters.

## Config

`<agent dir>/ask-user.json` (`getAgentDir()`), optional:

```json
{ "timeoutMs": 600000 }
```

- `timeoutMs`: integer ≥ 0, default `600000` (10 minutes); `0` disables the timeout.
- A missing file is fine. An invalid value, a broken file or an unknown key gives the default and a
  warning, shown with `ctx.ui.notify(…, 'warning')` on `session_start`. Loading never throws.

## Key bindings (dialog)

| Key | Action |
| --- | --- |
| Up / Down, or k / j | Move the cursor |
| Space | Select (single) or toggle (multi); on `Other…` opens the text input |
| Enter | Single: choose and go to the next question. Multi: confirm when at least one option or text is set. On `Other…`: open the text input. On review: submit |
| Left / Right, or h / l; Tab / Shift+Tab | Previous / next question, answers are kept |
| Esc | In the text input: close it. Otherwise: cancel |

In the text input, type, Backspace deletes, Enter saves. After the last question a review screen
offers Submit (Enter) and Back (Left); Enter with unanswered questions jumps to the first one.
Bindings go through pi's keybinding ids; space and shift+tab have no id and use `matchesKey`. `h j k l` are plain keys and work only outside the text input.

## Resolved VERIFY items (pi 1.7.0)

- Keybinding ids `tui.select.up/down/confirm/cancel`, `tui.input.tab`,
  `tui.editor.cursorLeft/cursorRight` exist. No id exists for space or shift+tab.
- Pi has no native multi-select; the fallback emulates it.
- `registerTool` supports `outputSchema`; `structuredContent` carries the details.
- `select`, `input` and `custom` emit `ui_prompt_start/end` with `blockedKind` / `blocked`.
- `custom()` has no `signal` or `timeout` option; `src/dialog.ts` wires an abort listener and a
  timer by hand and always releases them.

## Open items

- Whether foreground subagents get a UI is unresolved. Without one they take the `unavailable`
  path.
- Overlap with guard dialogs is accepted: pi does not queue custom overlays and each extension
  keeps its own queue, so an `ask_user` overlay and a guard prompt can be visible together.

## Files

`src/types.ts` shared types, `schema.ts` TypeBox schemas, `validate.ts`, `result.ts`, `state.ts`
(reducer) and `layout.ts` (view and wrapping) are pure and import nothing from pi. `config.ts`
reads the file. `dialog.ts`, `fallback.ts`, `render.ts`, `queue.ts` and `index.ts` talk to pi.
