# Checkpoint Extension Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Snapshot the work tree each turn and offer to restore it after `/fork`, `/clone` and `/tree`.

**Architecture:** Three modules: `git.ts` runs git plumbing with `node:child_process` (it needs `GIT_INDEX_FILE`, which
`pi.exec` cannot set), `points.ts` is the pure restore-point lookup over session entries, `index.ts` wires Pi events.
State lives in hidden `checkpoint` session entries plus git refs; nothing goes to user directories.

**Tech Stack:** TypeScript, Pi 1.9.1 extension API, git plumbing (`read-tree`, `add -A`, `write-tree`, `commit-tree`,
`update-ref`, `for-each-ref`, `checkout-index`, `diff`), Vitest via `vp test`, the harness TUI driver.

**Spec:** `.temp/checkpoint/spec.md`

## Global Constraints

- Work in `.worktrees/upstream-features`; `vp` for every workspace command.
- Scaffold with `.agents/skills/add-extension/scripts/add.ts checkpoint` (adds the package, docs page, plugins entry and
  the shared `extensions` list). Package shape, exact peer deps, no Pi or typebox in `dependencies`.
- `src/config.ts` imports nothing from Pi; every option has `default` and `description`; `additionalProperties: false`.
- Dialogs only through `createDialogs(pi, 'checkpoint')` from `@devastion/ui/dialogs`.
- Ref namespace from `APP_NAME` (`@earendil-works/pi-coding-agent`), never a hardcoded agent name.
- No code comments. Commit only after the user approves; message format per AGENTS.md.

## Review Focus

- A repo with no commits yet (no `HEAD`): snapshot must still work (no parent). Pinned in Task 1.
- `cwd` is a subdirectory of the repo: snapshot and restore cover the whole work tree. Pinned in Task 1.
- `/fork` of the very first user message, before any checkpoint exists on its ancestors: no prompt, no error. Task 2.
- Restore when a file became a directory (or vice versa) between snapshots. Pinned in Task 1.
- The `checkpoint` custom entry appended at `turn_start` must not break `/fork`'s message list or the LLM context
  (custom entries are outside context). Checked in Task 4's end-to-end test.

---

### Task 1: git plumbing (`src/git.ts`)

**Files:**
- Create: `packages/checkpoint/src/git.ts`
- Test: `packages/checkpoint/tests/git.test.ts` (real git in a `mkdtemp` repo)

**Interfaces:**
- Produces:
  - `workTree(cwd: string): Promise<string | undefined>`: `git rev-parse --show-toplevel`, undefined outside a repo.
  - `snapshot(root: string, refPrefix: string, previous?: string): Promise<string>`: returns a commit sha; reuses
    `previous` when its tree equals the new tree; updates `<refPrefix>/<sha>`.
  - `treeOf(root: string, commit: string): Promise<string>`.
  - `currentTree(root: string): Promise<string>`: the tree a snapshot would have now, without creating a commit or ref.
  - `restore(root: string, commit: string, refPrefix: string): Promise<string>`: takes an undo snapshot, makes the work
    tree match `commit`, returns the undo sha.
  - `prune(root: string, refPrefix: string, olderThanDays: number, now: number): Promise<number>`: deleted count.

- [ ] **Step 1: Write the failing tests**

Names and assertions:
- `captures untracked files and skips ignored ones`: repo with `.gitignore` = `ignored.txt`; write `new.txt`,
  `ignored.txt`; `snapshot` → `git ls-tree -r --name-only <sha>` contains `new.txt`, not `ignored.txt`.
- `leaves the index and stash list alone`: stage `a.txt` change; `snapshot`; `git diff --cached --name-only` still
  `a.txt`; `git stash list` empty.
- `works before the first commit`: `git init` only, write `a.txt`; `snapshot` returns a sha.
- `reuses the previous commit when nothing changed`: two snapshots, same sha.
- `restores changed, added and removed files`: snapshot S; edit `a.txt`, add `b.txt`, delete `c.txt`, replace file
  `d` with directory `d/x`; `restore(S)` → `a.txt` old content, no `b.txt`, `c.txt` back, `d` is a file; `ignored.txt`
  untouched; restoring the returned undo sha brings the edits back.
- `restores the whole tree from a subdirectory`: `workTree` from `sub/` returns the root.
- `prunes refs older than the limit`: two snapshots; `prune(root, prefix, 14, now + 15 days)` → `2`, refs gone.

- [ ] **Step 2: Run to verify they fail** — `vp test packages/checkpoint` — FAIL (module missing).

- [ ] **Step 3: Implement `git.ts`**

Run git with `execFile('git', ['-C', root, …], { env: { ...process.env, GIT_INDEX_FILE } })`. Snapshot: copy
`git rev-parse --git-path index` (if present) to a temp file under `os.tmpdir()`, `add -A :/`, `write-tree`,
`commit-tree <tree> [-p HEAD] -m checkpoint`, `update-ref`, delete the temp index. Restore: undo = `snapshot`; files to
delete = `git diff --name-only --diff-filter=A <commit> <undo>`; remove them (then empty parent dirs); `read-tree
<commit>` into a temp index and `checkout-index -a -f` with it. Prune: `for-each-ref --format=%(refname) %(committerdate:unix) <prefix>`,
`update-ref -d`.

- [ ] **Step 4: Run to verify they pass** — `vp test packages/checkpoint` — PASS.

### Task 2: restore points (`src/points.ts`)

**Files:**
- Create: `packages/checkpoint/src/points.ts`
- Test: `packages/checkpoint/tests/points.test.ts`

**Interfaces:**
- Produces:
  - `type Entry = { id: string; parentId: string | null; type: string; customType?: string; data?: unknown }`
  - `checkpointsOf(entries: ReadonlyArray<Entry>): Map<string, string>` (entryId → commit, from `checkpoint` entries,
    validated with `in` narrowing; later entries win).
  - `restorePoint(getEntry: (id: string) => Entry | undefined, leafId: string | null, checkpoints: Map<string, string>): string | undefined`
  - `forkLeaf(getEntry, entryId: string, position: 'before' | 'at'): string | null` (parent for `before`, the entry for `at`).

- [ ] **Step 1: Write the failing tests**: `restorePoint` returns the leaf's own checkpoint; else the nearest
  ancestor's; `undefined` when no ancestor has one or `leafId` is null; `forkLeaf(…, 'before')` is the parent and
  `null` for a root entry; `checkpointsOf` ignores malformed data.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** (walk `parentId`). **Step 4: Run** — PASS.

### Task 3: the extension (`src/config.ts`, `src/index.ts`)

**Files:**
- Create via `add.ts`: `packages/checkpoint/{package.json,src/index.ts,src/config.ts}`, `apps/docs/extensions/checkpoint.md`
- Modify: `apps/agents/agent.config.ts` (done by `add.ts`), `packages/plugins/plugins.ts` (generated)
- Test: `packages/checkpoint/tests/checkpoint.test.ts` (fake `pi`/`ctx` in the style of `packages/todo/tests/todo.test.ts`,
  `git.ts` mocked with `vi.mock`)

**Interfaces:**
- Consumes: Task 1 and Task 2 exports.
- Config: `name = 'checkpoint'`, `schema` with `enabled: boolean = true`, `retentionDays: integer ≥ 1 = 14`.
- Entry: `pi.appendEntry('checkpoint', { entryId, commit })`.

- [ ] **Step 1: Write the failing tests**:
  - `snapshots at turn start and on settle, keyed by the leaf`: `turn_start` with leaf `u1` → one `checkpoint` entry
    `{ entryId: 'u1' }`; `agent_settled` with leaf `a1` → `{ entryId: 'a1' }`.
  - `asks before restoring on fork and restores on yes`: branch with checkpoint on `a0`; `session_before_fork`
    `{ entryId: 'u1', position: 'before' }` whose parent is `a0`; confirm → `restore` called with `a0`'s commit.
  - `does not ask when the trees match` (`currentTree` equals `treeOf`).
  - `does not ask without a restore point`.
  - `restores after tree navigation` (`session_tree` `{ newLeafId }`).
  - `does nothing without a UI or outside a repo` (no `git.ts` calls).
  - `prunes at session start with retentionDays`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement**: on `session_start` resolve `workTree(ctx.cwd)` once, `prune`, rebuild the map with
  `checkpointsOf(ctx.sessionManager.getBranch())`; `turn_start` and `agent_settled` → `snapshot(root, prefix, last)`
  then `appendEntry`; `session_before_fork` → `forkLeaf` → offer; `session_tree` → `event.newLeafId` → offer. Offer:
  `restorePoint` → compare trees → `dialogs.confirm(ctx, { title: 'Restore files to this point?', body: '<n> files differ' })`
  → `restore` → `ctx.ui.notify('Files restored. Undo: git checkout <short> -- :/', 'info')`. Snapshot failures notify
  once per session as a warning and never throw into Pi. Prefix: `refs/${APP_NAME}/checkpoints`.
- [ ] **Step 4: Run** — PASS. Then `vp run check` — PASS.
- [ ] **Step 5: Write `apps/docs/extensions/checkpoint.md`** (behaviour, options, what is never touched) and a short
  `apps/docs/development/internals.md` section on why `git.ts` bypasses `pi.exec` and how restore points are chosen.

### Task 4: end-to-end

**Files:**
- Create: `tools/harness/test/checkpoint.e2e.ts`

- [ ] **Step 1: Write the test** `restores files after forking a turn` with `sandbox.tui()`: `git init` the project and
  commit `a.txt` = `old`; mock model turn 1 writes `a.txt` = `new` and `b.txt`, then answers `Done.`; send the prompt;
  wait for `Done.`; send `/fork`, pick the first user message, wait for `Restore files to this point?`, choose Yes;
  assert `a.txt` is `old` and `b.txt` does not exist. Second case `keeps files when declined`: choose No, files unchanged.
- [ ] **Step 2: Build and run** — `vp run build -- --agent agent` then
  `vp run @devastion/harness#test:e2e checkpoint` — PASS.
- [ ] **Step 3: Build and verify** — `.agents/skills/build-and-verify/scripts/run.sh` — PASS.
- [ ] **Step 4: Offer the commit**: `Add the checkpoint extension`.
