# Review Extension Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `/review` runs the bundled review skill on a chosen target in a separate branch; `/end-review` returns.

**Architecture:** `target.ts` is pure (argument parsing, default choice, target sentences); `git.ts` wraps the
`pi.exec` calls for git and gh; `index.ts` registers both commands, drives the kit dialogs and the session tree, and
keeps state in `review-session` entries.

**Tech Stack:** TypeScript, Pi 1.9.1 (`navigateTree`, `waitForIdle`, `sendUserMessage` with `expandPromptTemplates`,
`pi.exec`, `pi.getCommands`), `@devastion/ui/dialogs`, Vitest, harness TUI driver.

**Spec:** `.temp/review/spec.md`

## Global Constraints

- Work in `.worktrees/upstream-features`; `vp` for every workspace command.
- Scaffold with `.agents/skills/add-extension/scripts/add.ts review`. Package shape and exact peer deps.
- Dialogs only through `createDialogs(pi, 'review')`. The review instructions stay in `skills/review`; this package
  holds only the target sentences, `SUMMARY_PROMPT` and `FIX_PROMPT`.
- No code comments. Commit only after the user approves.

## Review Focus

- `branch main` when `main` has no upstream and no local ref (only `origin/main`): resolve `origin/<name>` before
  failing, and name the branch in the error. Pinned in Task 1.
- A repo with a detached `HEAD`: the default choice is `commit`, and `originBranch` is `null` (no switch-back offer).
  Pinned in Task 1 and Task 2.
- `pr https://github.com/o/r/pull/12/files` (URL with a suffix): parses to `12`. Pinned in Task 1.
- `gh` missing or not logged in: the error names `gh` and its stderr; nothing is checked out. Pinned in Task 2.
- `/end-review` after the user `/tree`-navigated away inside the review: state comes from the branch, so it reports
  "No review session to end." rather than navigating to a stale origin. Pinned in Task 2.

---

### Task 1: targets (`src/target.ts`)

**Files:**
- Create: `packages/review/src/target.ts`
- Test: `packages/review/tests/target.test.ts`

**Interfaces:**
- Produces:
  - `type Target = { kind: 'uncommitted' } | { kind: 'branch'; base: string } | { kind: 'commit'; sha: string } | { kind: 'pr'; number: number }`
  - `parseArgs(args: string): { target?: Target; extra?: string } | { error: string }` (quotes honoured in `--extra "…"`
    and `--extra=…`; unknown target → error listing the four).
  - `defaultKind(state: { dirty: boolean; branch: string | null; defaultBranch: string }): Target['kind']`.
  - `targetSentence(target: Target, facts: { mergeBase?: string; title?: string; head?: string }): string`, e.g.
    `Review the uncommitted changes (staged, unstaged and untracked) against HEAD: git diff HEAD, plus git status for untracked files.`,
    `Review this branch against main from merge base <sha>: git diff <sha>.`,
    `Review commit <sha> (<title>): git show <sha>.`,
    `Review pull request #12 "<title>", checked out as <head>, against <base> from merge base <sha>: git diff <sha>.`
- [ ] **Step 1: Write the failing tests** for each export, including the Review Focus cases (PR URL with suffix,
  detached HEAD → `commit`) and the exact sentences above.
- [ ] **Step 2: Run** — `vp test packages/review` — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.

### Task 2: git facts and the commands (`src/git.ts`, `src/index.ts`, `src/config.ts`)

**Files:**
- Create via `add.ts`: `packages/review/{package.json,src/index.ts,src/config.ts}`, `apps/docs/extensions/review.md`
- Create: `packages/review/src/git.ts`
- Test: `packages/review/tests/review.test.ts` (fake `pi` with a scripted `exec`, fake `ctx` with `navigateTree`,
  `waitForIdle`, `isIdle`, `sessionManager`; dialogs mocked)

**Interfaces:**
- Consumes: Task 1.
- Produces (`git.ts`, each taking `exec: ExtensionAPI['exec']` and `cwd`): `isRepo`, `isDirty(includeUntracked: boolean)`,
  `currentBranch(): string | null`, `defaultBranch(): string` (`symbolic-ref refs/remotes/origin/HEAD`, else `main`,
  else `master`), `localBranches()`, `recentCommits(n = 20): Array<{ sha; title }>`, `mergeBase(base): string`
  (upstream, then `<base>`, then `origin/<base>`), `prInfo(n)`, `checkoutPr(n)`, `switchTo(branch)`. Failures throw an
  `Error` naming the command and its stderr.
- Entry: `review-session` `{ originId: string | null; originBranch: string | null }`; the active session is the last
  such entry on the current branch.
- Config: `name = 'review'`; `enabled: boolean = true`.

- [ ] **Step 1: Write the failing tests**:
  - `starts an uncommitted review on a fresh branch`: non-empty session → `navigateTree(firstId, { summarize: false, label: 'review' })`,
    `setEditorText('')`, `appendEntry('review-session', { originId: leafId, originBranch: 'feature' })`, then
    `sendUserMessage` starting `/skill:review Review the uncommitted changes` with `{ expandPromptTemplates: true }`.
  - `runs in place in an empty session` (`originId: null`, no navigation).
  - `appends the extra instruction`.
  - `preselects uncommitted on a dirty tree` (first option of the select).
  - `refuses a pull request on a dirty tree before checkout` (no `gh pr checkout` call).
  - `refuses when busy, outside a repo, during a review, and without the review skill` (`pi.getCommands()` lacks
    `skill:review`; confirm the field names against Pi 1.9.1 `docs/extensions.md` §pi.getCommands before writing).
  - `end-review returns without a summary`; `end-review fixes with a summary and the fix prompt`;
    `end-review offers to switch back after a PR review`; `end-review without a session only notifies`.
  - `gh failure names gh and its stderr`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement**: both handlers `await ctx.waitForIdle()` only after the busy check; `navigateTree` is
  called from the command context only; the widget is set from the branch on `session_start` and `session_tree`.
- [ ] **Step 4: Run** — PASS; `vp run check` — PASS.
- [ ] **Step 5: Write `apps/docs/extensions/review.md`** (targets, the branch model, end choices, that git/gh run
  outside the gate behind the PR confirm) and update `skills/review/SKILL.md` only if it must mention `/review`
  (one line pointing at the command; no instructions moved).

### Task 3: end-to-end

**Files:**
- Create: `tools/harness/test/review.e2e.ts`

- [ ] **Step 1: Write the tests** with `sandbox.tui()` in a git-initialised project with one commit and an edited file:
  - `reviews uncommitted changes on a fresh branch`: one main turn (`hello` → `Hi.`), then `/review uncommitted`;
    the next request's messages do not contain `hello`, and its last user message contains the review skill's
    heading and `git diff HEAD`.
  - `returns to the origin with end-review`: then `/end-review`, choose *Return*; send `again`; that request contains
    `hello` and not `git diff HEAD`.
- [ ] **Step 2: Build and run** — `vp run build -- --agent agent`; `vp run @devastion/harness#test:e2e review` — PASS.
- [ ] **Step 3: Build and verify** — `.agents/skills/build-and-verify/scripts/run.sh` — PASS (no prompt template named
  `review` or `end-review`).
- [ ] **Step 4: Offer the commit**: `Add the /review and /end-review commands`.
