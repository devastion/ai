# Plan: review criteria, statusline timer, session names, lsp

Four independent steps, one worktree each, in this order. Git UI and stream rules are out of scope. Every step is
reversible until committed.

## Decisions

- lsp: port pi-lsp (renamed `lsp`) into `@devastion/tools`, including hover, definitions, references and symbols.
- lsp diagnostics add to the CLI checkers' results; they do not replace them.
- Language servers start automatically, project-local binaries included.
- Review: map the severity groups to P0–P3 and add structured output.
- Session names: generated after 2 runs.
- Turn timer: part of `statusline`.

## Assumptions

- Structured output means fixed fields per finding in the reviewer's text reply: `title`, `priority` (P0–P3),
  `confidence` (0–1), `path:lines`, a one-paragraph body (trigger and impact), plus a verdict block (correct or
  incorrect, 1–3 sentences, confidence). Subagents return text only (`packages/subagents/src/definitions.ts` reads only
  `name`, `description`, `tools`, `model`); schema-validated JSON would need code in `packages/subagents` and is a
  follow-up, after the `tf-03` worktree merges.
- Severity mapping: P0 = blocking, P1 = should fix, P2–P3 = nit, so `packages/review` prompts, the review skill and docs
  keep working.
- "After 2 turns" means after the second completed user prompt (two agent runs), not two Pi turns (one model request
  each).
- lsp lives in `packages/tools/src/lsp/`; the diagnostics tool and settle checks call into it. Navigation tools are not
  diagnostics, so they stay out of `diagnostics/`.

## Steps

### 1. omp review criteria plus structured output (reversible)

- `packages/subagents/agents/reviewer.md`: omp's six report-only-if conditions (provable impact, actionable,
  unintentional, introduced in the patch, no unstated assumptions, proportionate rigour), the cross-boundary check
  (read the receiving side of any new value that crosses a module boundary), the per-finding fields, the verdict block,
  MIT attribution to can1357/oh-my-pi (`packages/coding-agent/src/prompts/agents/reviewer.md`).
- `skills/review/SKILL.md` (step 5) and `skills/review/references/checklist.md`: the same criteria and fields.
- `packages/review/src/index.ts`: add the P labels to the summary and fix prompt strings.
- Docs: `apps/docs/extensions/subagents.md` (reviewer line), `apps/docs/extensions/review.md`.
- Check: `vp run check`; `vp run build`, then `vp run @devastion/harness#test:e2e subagents review`. The review
  skill's `description` stays the same, so no routing evals.

### 2. Turn timer in statusline (reversible)

- `packages/statusline/src/index.ts`: start time on `agent_start`, cleared on `agent_settled`, a 1 s re-render while
  running (`unref`'d, stopped on `session_shutdown`).
- `packages/statusline/src/render.ts`: elapsed-time segment; after a run, the last run's duration until the next
  prompt.
- `apps/docs/extensions/statusline.md`.
- Clock formatting adapted from `@spences10/pi-turn-timer` 0.1.1 (MIT); its working-message text and "Completed in"
  session entry are left out.
- Check: `vp run check`; `.agents/skills/build-and-verify/scripts/run.sh`; footer seen in a manual run with
  `tools/harness/scripts/mock.ts`.

### 3. Session names (reversible)

- `packages/session-name/` (add-extension skill), regenerated `packages/plugins`, `apps/agents/agent.config.ts`,
  `apps/docs/extensions/session-name.md`. Ported from `@spences10/pi-session-name` 0.1.1 (MIT).
- After the second completed run, if the session has no name, ask a model for a 2–5 word kebab-case name from the first
  user prompt and the latest answer only (no tool output, no thinking). `/session-name` retries. A name set with
  `/name` always wins. The statusline already shows the name.
- Options: `enabled` (`true`), `afterRuns` (`2`), `model` (default: the session model). One small request per named
  session.
- Check: `vp run check`; build-and-verify; manual mock run where the mock replies with a name.

### 4. lsp (reversible; largest step)

- Port `@spences10/pi-lsp` 0.1.0 (MIT) into `packages/tools/src/lsp/`:
  - `client.ts`: JSON-RPC over stdio (open/change/diagnostics/hover/definition/references/symbols, wait and version
    handling).
  - `servers.ts`: which server per language (TS 7 native / typescript-language-server, pylsp/basedpyright/pyright,
    gopls, rust-analyzer, svelte, ruby, java, lua).
  - `manager.ts`: one server per language, idle shutdown, cleanup.
  - `env.ts`: allowlist of environment variables passed to servers.
  - `format.ts`, `index.ts`.
- Not ported: `trust.js` (imports a package that is not installed), the `pi-tui-modal` screens, pi-lsp's own
  `turn_end` hook (settle checks already do that job).
- Tools: `lsp_hover`, `lsp_definition`, `lsp_references`, `lsp_document_symbols`, `lsp_find_symbol`, exposed as
  `deferred` with an `lsp` namespace so `tool_search` finds them. `/lsp status|restart` with screens built on
  `@devastion/ui` (`lint/ui.ts`).
- Diagnostics: the `diagnostics` tool and settle checks add LSP results, tagged `lsp:<language>`. "Validation
  incomplete" is reported as such and never counts as clean.
- Config (`packages/tools/src/config.ts`, new `lsp` object, replacing the `MY_PI_LSP_*` variables): `enabled`,
  `idleTimeoutSeconds` (300), `waitMs` (1500), `pythonServer` (`auto`), `envAllowlist`, `servers` (command overrides).
  `withoutProjectCommands` in `src/index.ts` strips `lsp.servers` from project files.
- Servers start automatically, project-local binaries included; the docs say they run outside the safety gate.
- Lint: a name allowlist (`'HOME'`, `'PATH'`, …) read through a variable does not trip `paths/no-home-dir` (it flags
  only `process.env.HOME` and destructuring), so no suppression.
- Also: `src/index.ts` (register, start, stop), `apps/docs/extensions/tools.md` (behaviour, MIT attribution to
  spences10/my-pi).
- Check: `vp run check`; `vp test` (existing `diagnostics` and `settle-check` tests); `vp run build`, then
  `vp run @devastion/harness#test:e2e diagnostics settle-check`; manual run against this repo: a type error, plus
  hover, definition and references on it.

## Approval points

- New tests, before step 4 ends. Proposed: an LSP diagnostic for a type error at the right line; "incomplete" never
  reported as clean; a project file cannot set `lsp.servers`; session naming fires after 2 runs, not after 1, and not
  when a name exists.
- Commits: one per step, after its checks pass, each approved separately.
- Merging to main: user decision.
- Removing worktrees: after merge, once `git status` is clean.
- No runtime dependencies are added.

## Open questions (none blocking)

1. Schema-validated JSON from the reviewer (code in subagents, after `tf-03` merges)?
2. Keep pi-turn-timer's "Completed in" session entry in step 2?
3. Session-name model: the session model, or Haiku?
4. `src/lsp/` acceptable, or move it under `diagnostics/lsp/`?
