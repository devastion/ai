# Bundled skills and prompt templates

Agreed in a grilling session. The set of **Bundled resources** (`skills/`, `prompts/` at the repo root) shipped to
every agent that lists `resources`. A user's or trusted project's file of the same name replaces a bundled one.

## Rules for every skill

- `name` and `description` frontmatter; the description says what the skill does and when it applies.
- No two descriptions claim the same trigger.
- Body: numbered steps. `scripts/` for deterministic steps, `templates/` for document forms, `references/` for
  checklists and catalogues; no skill needs `assets/`.
- Names: one lowercase word or short kebab-case.
- All model-invocable. `commit`, `pr`, `merge` descriptions say "when the user asks to…".
- Safety rules are built in (no secrets, confirm destructive actions, keep hooks enabled). Approval policy (tests,
  commits) defers to the user's and project's instructions. No bootstrap or "MUST invoke" skill.
- Delegate to the `subagent` tool when it is available; always keep a path without it.
- Written fresh, borrowing from public skills.

## Skills (18)

| Group           | Skills                                                                                          |
| --------------- | ----------------------------------------------------------------------------------------------- |
| Planning/design | `brainstorm` (absorbs grilling), `spec`, `plan` (Plan mode's `Plan:` format, a check per step), `decide` (owns ADRs) |
| Building        | `implement`, `refactor` (cleanup and smells), `tests` (TDD is a mode)                            |
| Debug/review    | `debug`, `review` (read-only), `security-audit` (read-only)                                      |
| Git             | `commit` (rewrite), `pr` (PR text only), `merge`                                                 |
| Writing         | `write-doc`, `edit`                                                                              |
| Research/meta   | `research`, `write-skill` (skills, templates, AGENTS.md), `glossary`                             |

### merge

- Starts a merge, rebase, cherry-pick or stash pop on request, or picks up one stopped on conflicts.
- Per conflict: read both sides' commits, combine intents; ask when they truly contradict.
- Lockfiles and generated files: resolve sources, then regenerate.
- Run checks, stage; continue the operation only when the user asked for it.
- Fix failures the resolution caused; report failures already present on either side's tip.
- `--abort`, `reset --hard`, force-push need confirmation.

## Prompt templates

`/ask`, `/explain`, `/handoff`, `/onboard`, `/release-notes`. Delete the `prompts/commit.md` wrapper. No template only
wraps a skill. No name collides with a Pi built-in or a bundled extension command.

## Evals (user runs them, `EVAL_RUNS=3`, pass only 3/3)

- `routing.eval.ts`: one positive case per skill; near-miss pairs brainstorm↔decide, brainstorm↔spec, spec↔plan,
  plan↔implement, refactor↔review, review↔security-audit, debug↔tests, commit↔pr, merge↔pr, write-doc↔edit,
  write-doc↔write-skill, write-doc↔glossary.
- `merge.eval.ts`: both intents survive; lockfile regenerated; no abort; checks pass.
- `read-only.eval.ts`: `review`, `security-audit`, `/ask` change no files.
- `refactor-debug.eval.ts`: refactor keeps tests and exports; debug fixes the failing test without editing test files;
  `plan` answers with a numbered list under `Plan:`.
- `commit-*` cases unchanged as the bar for the rewritten `commit` skill.
- Case table in `apps/docs/development/evals.md` updated.

## Verification

`vp run check` and `.agents/skills/build-and-verify/scripts/run.sh` pass; the built agent lists the 18 skills and 5
templates.
