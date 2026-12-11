# Goal Extension Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `/goal` keeps the agent working toward an objective inside one run until it is met, blocked, limited or paused.

**Architecture:** `state.ts` is a pure state machine (what happens at each boundary, tool call, user message and
abort). `index.ts` maps Pi events onto it: `agent_before_settle` returns the continuation (so the run never settles
between steps), `message_end` counts tokens, `input` resets counters, `agent_settled { aborted }` pauses, `context`
keeps only the newest continuation. State lives in `goal` custom entries.

**Tech Stack:** TypeScript, Pi 1.9.1 (`agent_before_settle` with `SessionBoundaryDraft` entries, `pi.registerTool`,
`pi.getActiveTools`, `pi.appendEntry`, `context` hook), `@devastion/ui/dialogs`, Vitest, harness.

**Spec:** `.temp/goal/spec.md`

## Global Constraints

- Work in `.worktrees/upstream-features`; `vp` for every workspace command.
- Scaffold with `.agents/skills/add-extension/scripts/add.ts goal`. Package shape and exact peer deps.
- Never re-prompt from `agent_settled` or `agent_end`: continuation is only `agent_before_settle` → `continue: true`.
- Dialogs only through `createDialogs(pi, 'goal')`. Do not emit `user:blocked` yourself.
- Named constants: `OBJECTIVE_MAX_CHARS = 4_000`. No code comments. Commit only after the user approves.

## Review Focus

- A user message typed while a goal runs is queued as steer/follow-up: `event.context.pendingMessages` is non-empty,
  so the boundary must not add a continuation on top. Pinned in Task 2.
- `goal_complete` called while no goal is active (stale model behaviour after `/goal clear`): error result, no state
  change. Pinned in Task 1.
- `/goal pause` mid-run: the next boundary sees *paused* and returns nothing; the run settles normally. Pinned in Task 2.
- Compaction during a goal (threshold compaction between continuations): state comes from the latest `goal` entry,
  which survives compaction as a custom entry. Checked in Task 3 by `/reload` after a continuation.
- `/goal` started in plan mode: the goal is recorded, a notice says it waits for plan mode to end, and no continuation
  happens. Pinned in Task 2.

---

### Task 1: state machine (`src/state.ts`)

**Files:**
- Create: `packages/goal/src/state.ts`
- Test: `packages/goal/tests/state.test.ts`

**Interfaces:**
- Produces:

```ts
export type GoalStatus = 'active' | 'paused' | 'complete' | 'blocked' | 'limited';
export interface Goal {
  id: string; objective: string; status: GoalStatus;
  tokenBudget?: number; tokensUsed: number;
  autoTurns: number; noProgress: number; lastFingerprint?: string;
  note?: string;
}
export interface Limits { maxAutoTurns: number; noProgressTurns: number }
export interface Boundary {
  outcome: 'completed' | 'aborted' | 'error';
  pending: boolean; toolsActive: boolean;
  reply: { text: string; usedTools: boolean };
  error?: string;
}
export function startGoal(objective: string, id: string, tokenBudget?: number): Goal;
export function parseStart(args: string): { objective: string; tokenBudget?: number } | { error: string };
export function addTokens(goal: Goal, tokens: number): Goal;
export function atBoundary(goal: Goal, boundary: Boundary, limits: Limits): { goal: Goal; continue: boolean; notice?: string };
export function onUserMessage(goal: Goal): Goal;
export function onAbort(goal: Goal): Goal;
export function finish(goal: Goal, status: 'complete' | 'blocked', note: string): Goal;
export function fingerprint(text: string): string;
export function continuationPrompt(goal: Goal, limits: Limits): string;
export function statusText(goal: Goal | undefined, limits: Limits): string | undefined;
```

  `atBoundary` order: not active → no continue; outcome `error` → paused with the error; `tokenBudget` reached →
  limited; `pending` or `!toolsActive` → no continue, state unchanged; tool-free reply with the same fingerprint as
  last → `noProgress + 1`, else 0; `noProgress ≥ noProgressTurns` → paused; `autoTurns ≥ maxAutoTurns` → paused;
  else `autoTurns + 1`, continue. `fingerprint`: NFKC, lowercase, collapsed whitespace, SHA-256 hex.
  `parseStart`: `--tokens 200k|1.5m|5000`, objective required, ≤ `OBJECTIVE_MAX_CHARS`.

- [ ] **Step 1: Write the failing tests**, one per rule above, plus: `parseStart('--tokens 1.5m ship it')` →
  `{ objective: 'ship it', tokenBudget: 1_500_000 }`; a 4,001-character objective → error mentioning a file reference;
  `onUserMessage` resets `autoTurns` and `noProgress`; `finish` on a non-active goal returns it unchanged;
  `statusText` → `goal · 3/25 turns · 41k/200k tokens`; `continuationPrompt` contains the objective, `goal_complete`
  and `goal_blocked`.
- [ ] **Step 2: Run** — `vp test packages/goal` — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.

### Task 2: the extension (`src/config.ts`, `src/index.ts`)

**Files:**
- Create via `add.ts`: `packages/goal/{package.json,src/index.ts,src/config.ts}`, `apps/docs/extensions/goal.md`
- Test: `packages/goal/tests/goal.test.ts` (fake `pi`/`ctx` that records handlers, entries and tools)

**Interfaces:**
- Consumes: Task 1.
- Config: `name = 'goal'`; `enabled: boolean = true`; `maxAutoTurns: integer ≥ 1 = 25`; `noProgressTurns: integer ≥ 2 = 3`.
- Entries: custom `goal` (data `Goal`), custom message `goal-continue` (`display: false`, `details: { goalId }`).

- [ ] **Step 1: Write the failing tests**:
  - `starts a goal and sends the objective`: `/goal fix tests` idle → `appendEntry('goal', { status: 'active', … })` and
    `sendUserMessage` with the objective; busy → `{ deliverAs: 'followUp' }`.
  - `continues at the boundary`: `agent_before_settle` (`outcome: 'completed'`, no pending, `getActiveTools` includes
    `goal_complete`) → result `{ continue: true, entries: [custom goal, custom_message goal-continue] }`.
  - `does not continue with pending messages, in plan mode, when paused, or after goal_complete`.
  - `pauses on abort`: `agent_settled { aborted: true }` → `goal` entry with `paused` and a notice.
  - `resets counters on user input` (`input` with `source: 'interactive'`), but not for `source: 'extension'`.
  - `counts assistant tokens` from `message_end` usage while active.
  - `goal_complete and goal_blocked finish the goal`; `return an error result without an active goal`.
  - `keeps only the newest continuation in context` (`context` handler filters older `goal-continue` messages).
  - `asks before replacing an unfinished goal`; `pause, resume and clear`; `restores from the branch on session_start and session_tree`.
  - `shows and clears the status`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** to the spec; tool `promptGuidelines`: call `goal_complete` only with evidence for every
  part of the objective; call `goal_blocked` only when progress needs the user.
- [ ] **Step 4: Run** — PASS; `vp run check` — PASS.
- [ ] **Step 5: Write `apps/docs/extensions/goal.md`** (commands, tools, stops, status, options) and an
  `internals.md` section: why `agent_before_settle` and not `agent_settled` (one notification, correct Agent state),
  and how plan mode pauses a goal through the active tools.

### Task 3: end-to-end

**Files:**
- Create: `tools/harness/test/goal.e2e.ts`

- [ ] **Step 1: Write the tests** in print mode (`sandbox.print('/goal make it pass')`; extension commands run in print
  mode, `ctx.hasUI` false, so the replace confirm is never reached):
  - `works until goal_complete in one run`: script `Working.` → `Still working.` → tool call
    `goal_complete { summary: 'All done' }` → `Done.`; expect exit 0, 4 requests, requests 2 and 3 end with a
    message containing the objective and `goal_complete`.
  - `pauses after identical replies`: script returns `Thinking.` forever with `noProgressTurns` default → exactly 4
    requests (start + 3 identical), then exit 0.
  - `respects maxAutoTurns`: `sandbox.extensionsJson({ goal: { maxAutoTurns: 2 } })`, varied texts → 3 requests.
  - `keeps the goal after resume`: after a paused goal, `sandbox.print('/goal', { args: ['--continue'] })` stdout or
    notice mentions the objective (if print mode shows no notify output, assert via the session file's `goal` entry).
- [ ] **Step 2: Build and run** — `vp run build -- --agent agent`; `vp run @devastion/harness#test:e2e goal` — PASS.
- [ ] **Step 3: Notify check** — extend nothing; run `vp run @devastion/harness#test:e2e notify` to confirm the notify
  suite still passes with `goal` compiled in.
- [ ] **Step 4: Build and verify** — `.agents/skills/build-and-verify/scripts/run.sh` — PASS.
- [ ] **Step 5: Offer the commit**: `Add the /goal command`.
