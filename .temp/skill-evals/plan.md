# Skill evals Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each bundled skill carries its own `evals/` (agentskills.io format); every eval run is graded, compared with a
without-skill baseline, saved to committed history, and shown as per-model trend charts in the docs.

**Architecture:** `tools/evals` discovers `skills/*/evals/evals.json` and `triggers.json`, runs each quality case with
and without the skill through the existing `runEval`, grades deterministic checks plus model-graded assertions, and a
teardown writes a summary to `tools/evals/history/<skill>.json` (last 5 per model). A VitePress data loader reads the
history and a Vue component draws one Chart.js chart per skill and model.

**Tech Stack:** TypeScript (Node native type stripping), vite-plus test runner, Pi agent binary (`--mode json`,
`-p --no-tools`), VitePress 2 data loaders, Vue (from VitePress), `chart.js@4.6.3`.

**Spec:** this conversation's decisions, recorded below; sources: https://agentskills.io/skill-creation/evaluating-skills,
https://agentskills.io/skill-creation/optimizing-descriptions.

## Global Constraints

- Case file: `skills/<name>/evals/evals.json` = `{skill_name, evals: [{id, prompt, expected_output, files?, fixture?, git?, setup?, checks?, assertions?}]}`; input files in `skills/<name>/evals/files/`.
- Trigger file: `skills/<name>/evals/triggers.json` = `[{query, should_trigger, split: "train" | "validation"}]`, about 60/40, both splits holding positives and negatives.
- Grading: typed deterministic `checks` (mapped to `tools/evals/src/checks.ts`) plus model-graded `assertions`; a case passes only when all of both pass.
- Baseline: always without the skill, never skippable. Trigger queries run with the skill only; trigger threshold 0.5.
- Judge: the agent binary with `-p --no-tools --mode json`; `EVAL_JUDGE_PROVIDER` / `EVAL_JUDGE_MODEL` default to `EVAL_PROVIDER` / `EVAL_MODEL`.
- History: committed at `tools/evals/history/<skill>.json`, last 5 entries per model; no prompts, final text, stderr or grader evidence (those stay in gitignored `tools/evals/.eval/`).
- Docs: one chart per skill per model; runs never compared across models; one new dependency, `chart.js`, no `vue-chartjs`.
- `evals/` never ships beside the binary.
- Repo rules (AGENTS.md): `vp` only; no code comments; explanations live in `apps/docs/`; never hardcode agent names; clean env for binaries; commits, pushes and docs deploys each need approval.
- Paid model runs are started by the user.

## Review Focus

- A judge reply that is not valid JSON: that assertion fails with the parse error; the run continues. (Task 4)
- A run filtered with `EVAL_SKILL`: history for other skills stays untouched. (Task 5)
- `evals.json` edited between runs: the docs mark the run "cases changed" instead of reporting a regression. (Tasks 5, 6)
- The without-skill baseline still sees the skill through the `resources` extension: the baseline must prove the skill is absent (`skillRead(<name>, false)` holds in every baseline run). (Task 3)
- History with one entry, or a model with no baseline data: the page renders without errors. (Task 6)

---

### Task 0: Worktree (reversible)

- [ ] `git worktree add .worktrees/skill-evals -b skill-evals`, then `scripts/setup.sh --frozen-lockfile` inside it.
- [ ] Check: `vp run check` passes before any edit.

### Task 1: Format and validator (reversible)

**Files:**
- Create: `tools/evals/src/skill-cases.ts`, `tools/evals/scripts/check-evals.ts`
- Modify: `vite.config.ts` (task `check:evals`), root `package.json` `check` script

**Interfaces:**
- Produces: `loadSkillEvals(root: string): Array<SkillEvals>`; `SkillEvals = {skill: string; dir: string; cases: Array<SkillCase>; triggers: Array<TriggerQuery>}`; `SkillCase = {id: number; prompt: string; expectedOutput: string; files: Array<string>; fixture?: string; git: boolean; setup: Array<string>; checks: Array<CheckSpec>; assertions: Array<string>}`; `TriggerQuery = {query: string; shouldTrigger: boolean; split: 'train' | 'validation'}`; `CheckSpec` a tagged union over the factories in `src/checks.ts` (`fileEquals`, `fileExists`, `command`, `commandOutputMatches`, `toolCalled`, `anyToolResultContains`, `toolCalledWithPrefix`, `finalTextMatches`, `finalTextContainsUrl`, `skillRead`, `workspaceUnchanged`); `toCheck(spec: CheckSpec): Check`.
- Validation errors name the file and the field.

- [ ] Implement the loader and validator: unique ids, `skill_name` equals the directory, known check types, referenced files and fixtures exist, every case has a check or an assertion, both splits hold positives and negatives.
- [ ] Check: `vp run check` fails on a deliberately broken `skills/plan/evals/evals.json` (then delete it) and passes without it.

### Task 2: Keep `evals/` out of the build (reversible)

**Files:** Modify: `scripts/build-bin.ts` (the `BUNDLED_RESOURCES` copy loop)

- [ ] Add a `cpSync` filter excluding any `skills/*/evals` directory.
- [ ] Check: after `vp run build -- --agent <name>`, `apps/agents/dist/<name>/skills/*/evals` does not exist; `.agents/skills/build-and-verify/scripts/run.sh` passes.

### Task 3: Runner with the without-skill baseline (reversible)

**Files:**
- Create: `tools/evals/evals/skills.eval.ts`
- Modify: `tools/evals/src/run.ts`

**Interfaces:**
- Consumes: `loadSkillEvals`, `toCheck` (Task 1).
- Produces: `EvalCase.variant?: 'with_skill' | 'without_skill'`, `EvalCase.skill?: string`, `EvalCase.files?: Array<string>` (copied into the workspace); `EvalResult` gains `variant`, `skill`, `skillHash`, `evalsHash`; env `EVAL_SKILL` filters skills.

- [ ] Baseline: first try `--no-skills` plus `--skill` for the other bundled skills; if the `resources` extension still adds the skill, run from a temp copy of `dist` (symlinks except `skills/`) with `skills/<name>` removed.
- [ ] Every baseline run adds `skillRead(<name>, false)` to prove the skill was absent.
- [ ] Trigger queries: run `EVAL_RUNS` times with the skill, record the trigger rate, pass at 0.5; report train and validation separately.
- [ ] Results file name: `<skill>-<id>.<variant>.<run>.json`, triggers `<skill>-trigger-<n>.<run>.json`.
- [ ] Check: `vp check` types and lint pass; user starts one cheap paid run with `EVAL_SKILL=plan EVAL_RUNS=1 EVAL_ISOLATION=local`.

### Task 4: Model grading (reversible)

**Files:** Create: `tools/evals/src/grade.ts`; Modify: `tools/evals/src/run.ts`

**Interfaces:**
- Produces: `gradeAssertions(assertions: ReadonlyArray<string>, input: {finalText: string; diff: string; toolCalls: Array<{name: string; isError: boolean}>}): Promise<{results: Array<AssertionResult>; usage: Transcript['usage']}>`; `AssertionResult = {text: string; passed: boolean; evidence: string}`; `EvalResult` gains `assertions: Array<AssertionResult>` and `judgeUsage`.

- [ ] Grader prompt follows agentskills.io grading principles: PASS needs concrete evidence quoted from the output; unclear means FAIL; reply is a JSON array only.
- [ ] Invalid JSON: each assertion fails with the parse error as evidence; the run continues.
- [ ] `pass` = exit 0, all checks pass, all assertions pass.
- [ ] Check: user starts a cheap paid run; read the evidence in `.eval/`.

### Task 5: History (reversible to write; commit needs approval)

**Files:** Create: `tools/evals/src/history.ts`, `tools/evals/src/teardown.ts`, `tools/evals/history/`; Modify: `tools/evals/vite.config.ts` (`globalSetup`)

**Interfaces:**
- Produces: `tools/evals/history/<skill>.json` = `{skill: string; entries: Array<HistoryEntry>}`; `HistoryEntry = {date; runId; sha; dirty; agent; provider; model; runs; skillHash; evalsHash; variants: {with_skill: VariantSummary; without_skill: VariantSummary}; triggers?: {train: number; validation: number}}`; `VariantSummary = {passRate: {mean; stddev}; tokens: {mean; stddev}; durationMs: {mean; stddev}; cost: number; cases: Record<string, {checks: Record<string, boolean>; assertions: Record<string, boolean>}>}`.
- `appendHistory(skill, entry)`: keeps the last 5 entries per `provider/model`.

- [ ] Teardown summarises `.eval/<run id>/` and writes only the skills the run touched.
- [ ] Check: run the summariser on a sample `.eval/` folder (a hand-made result if none is stored); confirm no prompt, final text or evidence appears, 5-entry cap per model, other skills' files unchanged.

### Task 6: Docs page and charts (reversible)

**Files:**
- Modify: `apps/docs/package.json` via `vp add -D chart.js --filter @devastion/docs`; `apps/docs/.vitepress/config.ts` (sidebar)
- Create: `apps/docs/development/skill-evals.data.ts`, `apps/docs/development/skill-evals.md`, `apps/docs/.vitepress/theme/index.ts`, `apps/docs/.vitepress/theme/EvalTrend.vue`

**Interfaces:**
- Consumes: history files (Task 5).
- Produces: data loader export `{skills: Array<{skill: string; models: Array<{model: string; entries: Array<HistoryEntry>}>}>}`; `<EvalTrend :entries>` renders one line chart (with_skill and without_skill pass rate) plus a table.

- [ ] Per skill, one section per model: chart, then a table with the change from the previous run, the improvement over the baseline, tokens and cost, a regression flag, and "cases changed" when `evalsHash` differs.
- [ ] Chart.js is imported in `onMounted` only (no SSR).
- [ ] Check: `vp run @devastion/docs#build` succeeds; `preview` shows the charts with one entry and with several; `vp run lint:unused` and `vp run lint:boundaries` pass.

### Task 7: Move cases to JSON and add new ones (reversible; tests approved)

**Files:**
- Create: `skills/{commit,merge,refactor,debug,plan,review,security-audit,spec,tests,implement}/evals/evals.json`, `triggers.json` for every skill that had routing cases, `skills/commit/evals/files/` (from `tools/evals/fixtures/commit-*`)
- Delete: `tools/evals/evals/{commit,merge,refactor-debug,read-only,routing}.eval.ts`, moved fixtures, unused helpers in `src/setup.ts` and `src/checks.ts`

- [ ] Move every check one for one; `git: true` replaces `initRepo()`; shared `project` and `merge` fixtures stay and are named in `fixture`. The read-only case for the `/ask` prompt template is not a skill: keep it in a TypeScript case.
- [ ] Each routing near miss becomes `should_trigger: false` in the neighbour's `triggers.json`.
- [ ] Add assertions to the moved cases; add 2–3 new cases each for `spec`, `tests`, `implement`.
- [ ] Check: `check:evals` passes; compare old and new checks by hand; user starts one paid run.

### Task 8: Documentation (reversible)

**Files:** Modify: `apps/docs/development/evals.md`, `GLOSSARY.md` (Evals include model grading; Baseline; Trigger eval replaces Routing eval), `CODING_STANDARDS.md`, `skills/write-skill/SKILL.md`, `AGENTS.md` (Layout, Verification bullet)

- [ ] Check: `vp run check` passes.

### Task 9: Commit, push, deploy (irreversible; each needs approval)

- [ ] Prerequisites: AGENTS.md Verification passes (`vp run check`, `vp test`, build-and-verify `run.sh`); committed history holds no model output.
- [ ] Commit only after approval; push and the manual `docs.yml` deploy each need their own approval.
- [ ] Mitigation: a bad deploy is fixed by redeploying; committed history stays in git.

## Cost note

Paid runs (Tasks 3, 4, 7) spend money and send fixtures to the provider; the user starts them. The always-on baseline
and the grader roughly double each case's cost.
