# Btw Extension Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `/btw` answers side questions in an overlay panel from the session's conversation, without adding to it.

**Architecture:** The UI kit gains `chatView` (an overlay with a transcript and an input, driven by callbacks). The
`btw` package has `thread.ts` (pure: thread from entries, transcript building, request messages), `ask.ts` (one
streaming model call, usage), and `index.ts` (commands, wiring, entries).

**Tech Stack:** TypeScript, Pi 1.9.1 (`buildSessionContext`, `ctx.modelRegistry.streamSimple`/`complete`,
`pi.appendEntry`, `pi.appendUsage`), `@earendil-works/pi-tui` (`Input`, `wrapTextWithAnsi`), Vitest, harness TUI driver.

**Spec:** `.temp/btw/spec.md`

## Global Constraints

- Work in `.worktrees/upstream-features`; `vp` for every workspace command.
- Scaffold with `.agents/skills/add-extension/scripts/add.ts btw`. Package shape and exact peer deps.
- Only the UI kit calls `ctx.ui.custom`; `btw` uses `chatView` and `ctx.ui.notify`.
- A new kit export needs this consumer (it has one: `btw`); keep it in `@devastion/ui/views`, no new subpath.
- No code comments. Named constants for the transcript budgets. Commit only after the user approves.

## Review Focus

- `/btw` while a reply is already streaming in the panel: the input refuses with a hint instead of starting a second
  call. Pinned in Task 1.
- A session whose first message is huge (pasted log) exceeds the budget on its own: that turn is truncated, not
  dropped, so the question still has context. Pinned in Task 2.
- `/btw:inject` while the main agent streams: the summary is queued as a follow-up, not rejected. Pinned in Task 3.
- Model call fails (no auth, network): the panel shows the error line and the thread keeps no empty entry. Task 3.
- The session is replaced (`/new`, `/fork`) while the panel is open: the panel closes, nothing writes to the old
  session (`session_shutdown` aborts and closes). Pinned in Task 3.

---

### Task 1: UI kit chat view

**Files:**
- Create: `packages/ui/src/chat-view.ts`
- Modify: `packages/ui/src/views.ts` (export `chatView` and its types), `packages/ui/src/show.ts` (`ShowOptions.overlay?: boolean`,
  passed to `ui.custom` as `{ overlay: true, overlayOptions: { anchor: 'top-center', width: '80%' } }`)
- Test: `packages/ui/tests/ui.test.ts` (new `describe('chatView')`)
- Modify: `apps/docs/development/ui.md` (the view, its keys, that it is not a User wait)

**Interfaces:**
- Produces (from `@devastion/ui/views`):

```ts
export interface ChatTurn { question: string; answer: string }
export interface ChatReply { append(delta: string): void; finish(error?: string): void }
export interface ChatViewOptions {
  title: string;
  turns: ReadonlyArray<ChatTurn>;
  ask(question: string, reply: ChatReply, signal: AbortSignal): void;
  initialQuestion?: string | undefined;
  signal?: AbortSignal | undefined;
}
export function chatView(ctx: Pick<ExtensionContext, 'ui'>, options: ChatViewOptions): Promise<boolean>;
```

  Resolves `true` when the panel closes, `false` when no overlay could be shown (RPC, print).

- [ ] **Step 1: Write the failing tests** (render the component the kit builds, as the existing `ui.test.ts` does):
  - `shows earlier turns and asks on enter`: typing `hi` + Enter calls `ask('hi', …)`; the transcript shows `hi`.
  - `streams appended text and ignores enter while replying`: `append('Hel')`, `append('lo')` → `Hello` shown; a second
    Enter before `finish()` does not call `ask` and the hints say a reply is running.
  - `escape stops a reply, then closes`: first Esc aborts the `signal` given to `ask`; second Esc resolves `true`.
  - `asks the initial question on open`.
  - `pages the transcript with pageUp and pageDown, and typing j/k goes into the input`.
  - `returns false without an overlay` (`ui.custom` resolves `undefined`).
- [ ] **Step 2: Run** — `vp test packages/ui` — FAIL.
- [ ] **Step 3: Implement** `ChatView implements View` in `chat-view.ts` (an `Input` plus a transcript rendered with
  `wrapTextWithAnsi`, newest at the bottom, `TRANSCRIPT_LINES` visible) inside `DialogComponent`/`Panel`; `chatView`
  calls `show(ctx.ui, { signal, overlay: true }, …)` with no `blocked` (not a User wait).
- [ ] **Step 4: Run** — PASS; `vp run check` — PASS.

### Task 2: thread and transcript (`src/thread.ts`)

**Files:**
- Create: `packages/btw/src/thread.ts`
- Test: `packages/btw/tests/thread.test.ts`

**Interfaces:**
- Produces:
  - `ENTRY = 'btw-entry'`, `RESET = 'btw-reset'`
  - `interface ThreadTurn { question: string; answer: string; model: string }`
  - `threadOf(branch: ReadonlyArray<{ type: string; customType?: string; data?: unknown }>): Array<ThreadTurn>`
  - `transcript(messages: ReadonlyArray<Message>): string` (`Message` from `@earendil-works/pi-ai`, via
    `convertToLlm(buildSessionContext(entries, leafId).messages)`). Lines `User:`, `Assistant:`,
    `Tool call <name>: <json args>`, `Tool result <name>: <text>`; each tool result capped at `TOOL_RESULT_CHARS = 2_000`;
    whole transcript capped at `TRANSCRIPT_CHARS = 120_000` by dropping the oldest messages, truncating a single oversized one.
  - `requestMessages(transcriptText: string, thread: ReadonlyArray<ThreadTurn>, question: string): Array<Message>`:
    first user message `<conversation>\n…\n</conversation>`, then thread pairs as user/assistant, then the question.
  - `SYSTEM_PROMPT`, `SUMMARY_PROMPT` strings.
- [ ] **Step 1: Write the failing tests**: `threadOf` keeps only entries after the last reset and skips malformed data;
  `transcript` renders tool calls and results as text with no tool blocks; caps a long tool result; drops oldest
  messages past the budget; truncates a single oversized first message; `requestMessages` order and roles.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.

### Task 3: the commands (`src/ask.ts`, `src/index.ts`, `src/config.ts`)

**Files:**
- Create via `add.ts`: `packages/btw/{package.json,src/index.ts,src/config.ts}`, `apps/docs/extensions/btw.md`
- Create: `packages/btw/src/ask.ts`
- Test: `packages/btw/tests/btw.test.ts` (fake `pi`/`ctx`; `chatView` mocked to drive `ask`)

**Interfaces:**
- Consumes: Task 1 `chatView`, Task 2 exports.
- Produces: `streamAnswer(ctx, messages, onDelta: (t: string) => void, signal): Promise<{ text: string; usage?: Usage }>`
  over `ctx.modelRegistry.streamSimple(ctx.model, { systemPrompt: SYSTEM_PROMPT, messages }, { signal })`.
- Config: `name = 'btw'`; `enabled: boolean = true`.

- [ ] **Step 1: Write the failing tests**:
  - `answers in the panel and saves the turn`: `ask('q', reply)` streams deltas into `reply.append`, then one
    `appendEntry('btw-entry', { question: 'q', answer, model: 'provider/id' })` and one `appendUsage({ kind: 'btw', … })`.
  - `sends the thread so far with a follow-up`: second question's request contains the first pair.
  - `saves the partial answer when stopped`; `saves nothing and shows the error when the call fails`.
  - `/btw:new appends a reset`; `/btw:inject sends the summary and resets`, as a follow-up while busy;
    `/btw:inject with an empty thread only notifies`.
  - `closes the panel and aborts on session shutdown`.
  - `notifies without a UI` (`chatView` → `false`).
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement**: commands `btw`, `btw:new`, `btw:inject`; keep the open panel's `AbortController` to abort
  on `session_shutdown`; rebuild the thread from `ctx.sessionManager.getBranch()` each time the panel opens.
- [ ] **Step 4: Run** — PASS; `vp run check` — PASS.
- [ ] **Step 5: Write `apps/docs/extensions/btw.md`** (commands, panel keys, what the model sees, cost) and an
  `internals.md` note on the text transcript and why there are no tools (the gate's protected paths).

### Task 4: end-to-end

**Files:**
- Create: `tools/harness/test/btw.e2e.ts`

- [ ] **Step 1: Write the tests** with `sandbox.tui()` and a function mock script that answers by request content:
  - `answers a side question without touching the main context`: one main turn with a `read` tool call (so the history
    has tool blocks), then `/btw what did you read?` → panel shows the mock's side answer; Esc; send a main prompt;
    assert the side request had no `tools` and contained `Tool call read`, and the next main request's messages do not
    contain `what did you read?`.
  - `hands the thread back with btw:inject`: after a side question, `/btw:inject` → the next main request's last user
    message starts with `Summary of my side questions:`.
- [ ] **Step 2: Build and run** — `vp run build -- --agent agent`; `vp run @devastion/harness#test:e2e btw` — PASS.
- [ ] **Step 3: Build and verify** — `.agents/skills/build-and-verify/scripts/run.sh` — PASS.
- [ ] **Step 4: Offer the commits**: `Add a chat view to the UI kit` (Task 1) and `Add the /btw command` (Tasks 2–4).
