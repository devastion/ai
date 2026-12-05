# ask-user

Pi extension that registers the `ask_user` tool. The model asks the user 1–4 multiple-choice
questions (2–6 options each, optional free text) and gets the answers back. It also registers
the experimental `request_approval` tool, whose execution is disabled.

## Q&A

Run `/qna` in an idle TUI with an empty editor to extract questions from the latest assistant response on the active branch. The newest assistant response must be complete; the command does not fall back to an older response. The selected model receives that response and returns a JSON question list. The extension inserts editable `Q:` / `A:` pairs into the editor; it does not submit them.

The command needs a selected, authenticated model. Extraction runs in the background. Typing or submitting input cancels the request, even if the draft is later cleared. Existing drafts are not overwritten. If the editor, branch, session or idle state changes during extraction, the result is discarded. Press Escape to cancel; a session change or the 60-second timeout also cancels the request. A second `/qna` is rejected while a request is running. Invalid model output, including control characters in questions, and provider errors leave the editor unchanged. Extraction is model-generated and may miss or misinterpret questions; review the draft before sending it.

## Explicit consent

`request_approval` is registered inactive by default. Its execution is disabled even if manually
activated: it validates its parameters and returns `unavailable` without opening a prompt because
there is no verified presentation capability for the complete action and target. It never grants
approval. When using `ask_user` for consent, present the exact action and target separately first:
its display can normalize whitespace. Require an explicit affirmative user answer.
Never treat `ask_user` defaults, cancellation, timeout or unavailable as consent (a negative default
is safe only when ignored as consent). The `request_approval` tool's required
`action` and `target` are nonblank single lines of at most 500 characters, without control or
format characters. Registered tool results contain the action, target and `unavailable`.

The existing internal prompt implementation is experimental and accessible only through a test
seam, not the registered tool. In that implementation the user can approve once or decline; there
is no free-text response. TUI starts without a selection; RPC lists decline first. Its results can
also be `approved`, `declined`, `cancelled` or `timeout`; these are not available through the tool.
The fixed ten-minute timeout starts at invocation, including time spent in the queue, and cannot be
disabled. Cancellation and timeout return promptly; an active prompt retains the queue until its UI
call finishes, and a request that expires in the queue never opens a dialog. In TUI mode approval is
disabled unless the action, target and choices fit within the reported terminal dimensions; enlarge
the terminal or cancel.
Action and target are displayed as JSON strings with whitespace escaped as `\uXXXX`, preserving
leading, repeated, trailing and non-ASCII spaces; backslashes are JSON-escaped. RPC clients receive
these strings in the select title and are responsible for displaying them. TUI approval uses an inline
custom dialog: pi 1.8.0 stacks inline extension dialogs with selectors, unlike overlays. The screen
fit check uses terminal dimensions, not the height available after other TUI components; pi does not
expose an inline viewport height, so unusually tall footers or widgets can still obscure content.

The description is advisory: this tool does not enforce what happens afterward. A changed action
or target needs fresh consent. Guard is independent, may not cover every action, and is not a
substitute for explicit consent. The two extensions do not share a dialog queue.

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

`ask_user` calls share a promise queue and run one at a time, in call order. A failed call does not
block the next one. The disabled `request_approval` tool does not enter the queue.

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
