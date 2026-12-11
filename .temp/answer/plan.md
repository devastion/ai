# Answer Extension Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `/answer` turns the questions in the last assistant reply into a wizard and sends the answers back.

**Architecture:** `extract.ts` holds the pure parts (extraction prompt, JSON parsing with repair, the answers message);
`index.ts` registers the command, finds the reply, calls the model through `ctx.modelRegistry.complete`, asks through
the UI kit wizard and sends with `pi.sendUserMessage`.

**Tech Stack:** TypeScript, Pi 1.9.1 extension API, `@devastion/ui/dialogs`, Vitest, the harness TUI driver.

**Spec:** `.temp/answer/spec.md`

## Global Constraints

- Work in `.worktrees/upstream-features`; `vp` for every workspace command.
- Scaffold with `.agents/skills/add-extension/scripts/add.ts answer`. Package shape and exact peer deps.
- `src/config.ts` imports nothing from Pi; every option has `default` and `description`.
- Dialogs only through `createDialogs(pi, 'answer')`. No direct `ctx.ui.select/input/custom`.
- No hardcoded model names: the default is the session model.
- No code comments. Commit only after the user approves.

## Review Focus

- The last reply was aborted mid-stream (`stopReason: 'aborted'`): refuse, don't extract from partial text. Task 2.
- The extraction model returns `{"questions": []}` vs a non-object: different messages. Task 1 and Task 2.
- `/answer` typed while the agent is still streaming: the message is queued as a follow-up, not rejected. Task 2.
- Question text containing newlines or Markdown: the answers message keeps one `Q:`/`A:` block per question. Task 1.
- `options` with one entry or duplicates: still a valid select. Task 1 (dedupe in parsing).

---

### Task 1: pure parts (`src/extract.ts`)

**Files:**
- Create: `packages/answer/src/extract.ts`
- Test: `packages/answer/tests/extract.test.ts`

**Interfaces:**
- Produces:
  - `interface Question { question: string; context?: string; options?: Array<string> }`
  - `EXTRACTION_PROMPT: string` (system prompt: return only the JSON shape from the spec; include only questions
    addressed to the user; keep wording; `options` only when the reply lists choices).
  - `parseQuestions(text: string): Array<Question> | undefined` (undefined = no valid JSON object; tries a fenced block,
    the whole text, then first `{` to last `}`; drops entries without a non-empty `question`; dedupes options).
  - `answersMessage(pairs: ReadonlyArray<{ question: string; answer: string }>): string` (the spec's format; empty
    answer → `(no answer)`).

- [ ] **Step 1: Write the failing tests**: `parses a fenced json block`, `parses json wrapped in prose`,
  `returns an empty list for no questions`, `returns undefined for non-json`, `drops malformed entries and dedupes options`,
  `formats answers with (no answer) for blanks` with the exact expected string:
  `'My answers to your questions:\n\nQ: Which port?\nA: 8080\n\nQ: Keep logs?\nA: (no answer)'`.
- [ ] **Step 2: Run** — `vp test packages/answer` — FAIL.
- [ ] **Step 3: Implement** to the interfaces above.
- [ ] **Step 4: Run** — PASS.

### Task 2: the command (`src/config.ts`, `src/index.ts`)

**Files:**
- Create via `add.ts`: `packages/answer/{package.json,src/index.ts,src/config.ts}`, `apps/docs/extensions/answer.md`
- Test: `packages/answer/tests/answer.test.ts` (fake `pi`/`ctx`, `@devastion/ui/dialogs` mocked to return scripted
  wizard answers)

**Interfaces:**
- Consumes: Task 1 exports; `createDialogs(pi, 'answer').wizard`.
- Config: `name = 'answer'`; `enabled: boolean = true`; `model: string = ''`.

- [ ] **Step 1: Write the failing tests**:
  - `sends the answers as a user message`: branch ends with an assistant reply (`stopReason: 'stop'`); `complete`
    returns `{"questions":[{"question":"Which port?"},{"question":"Keep logs?","options":["yes","no"]}]}`; wizard
    returns `[{ text: '8080' }, { value: 'yes' }]` → `sendUserMessage` called once with the formatted text and no options.
  - `builds a select step with other for options`: inspect the wizard steps.
  - `queues the answers while the agent is busy`: `ctx.isIdle()` false → `{ deliverAs: 'followUp' }`.
  - `sends nothing when the wizard is cancelled`.
  - `refuses an unfinished reply` (`stopReason: 'aborted'`) and `refuses when there is no reply`.
  - `names the option for an unknown model`: `model: 'anthropic/nope'`, `modelRegistry.find` → undefined → error
    notify contains `answer.model` and `anthropic/nope`.
  - `clears the status after extraction`, also when `complete` throws.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement**: `pi.registerCommand('answer', { description: 'Answer the questions in the last reply', handler })`.
  Model: option split on the first `/` and `ctx.modelRegistry.find`, else `ctx.model`. Reply text from the content
  parts of type `text`.
- [ ] **Step 4: Run** — PASS; `vp run check` — PASS.
- [ ] **Step 5: Write `apps/docs/extensions/answer.md`**: the command, the message format, the option, how it differs
  from the `question` tool.

### Task 3: end-to-end

**Files:**
- Create: `tools/harness/test/answer.e2e.ts`

- [ ] **Step 1: Write the test** `answers the questions of the last reply` with `sandbox.tui()`. Mock script as a
  function: request 1 → text `Which port should I use? And should I keep logs?`; request 2 (system prompt is the
  extraction prompt) → the questions JSON; request 3 → `Thanks.`. Send a prompt, wait for the reply, send `/answer`,
  type `8080` Enter, `yes` Enter, confirm submit; wait for `Thanks.`; assert `model.requests[2].messages.at(-1).text`
  contains `Q: Which port should I use?\nA: 8080`.
- [ ] **Step 2: Build and run** — `vp run build -- --agent agent`; `vp run @devastion/harness#test:e2e answer` — PASS.
- [ ] **Step 3: Build and verify** — `.agents/skills/build-and-verify/scripts/run.sh` — PASS (also checks no prompt
  template is named `answer`).
- [ ] **Step 4: Offer the commit**: `Add the /answer command`.
