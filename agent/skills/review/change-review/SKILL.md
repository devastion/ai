---
name: change-review
description: Reviews a code change for defects and reports findings with evidence, read-only. Use when the user asks to review code or a diff, check for a regression or scope creep, summarize changes, or find races and edge cases.
---

# Change review

Find defects in a change and report them with evidence. Read-only: never modify files, commit or push.

## Defaults

- Target: the current changes, staged and unstaged. A base or range in the prompt replaces it.
- The prompt can name one focus from Pointers. Read its section of the reference before you start. With no focus, follow the Workflow and read no reference.
- If the target is missing and the focus has no default target, report that and stop.

## Workflow

1. **Prepare.** Get the change: `git diff HEAD` for the working tree, `git diff <base>...HEAD` plus `git diff <base>` for a base. If the target is code and not a change, read it directly. Read each changed file in full, not only the hunks.
2. **Inspect.** Apply the focus procedure. Trace callers of each changed interface and check each against its preconditions, postconditions and invariants. Check that tests cover the changed behavior and that no test or check was weakened.
3. **Classify.** Mark each finding **confirmed** (you traced it) or **risk** (you inferred it, with the check that would confirm it). Give it a severity: blocker, major or minor.
4. **Report.** Fill `templates/report.md`, findings ordered by severity.

### Standards and Spec axes

Focus `review` and `scope` use the two axes of the `code-review` skill, run one after the other in this context:

- **Standards**: the repo's documented rules (`AGENTS.md`, `CONTRIBUTING.md`, lint config) plus the smell baseline in `code-review`. A documented rule wins over the baseline. A smell is always a judgement call.
- **Spec**: the task, issue or spec that asked for the change. Quote the line for each finding.

Keep the findings of each axis apart. When no spec exists, skip that axis and list it under Open. Do not spawn sub-agents and do not ask for a fixed point: use this skill's target.

## Validation

Before you report, check that each finding has evidence (`path:line`, a command result or a concrete scenario), is classified and is actionable.

## Gotchas

- Do not report style preferences that tooling already enforces.
- Do not drop an axis silently.
- `git diff <base>...HEAD` misses uncommitted work. Add `git diff <base>`.

## Pointers

| Focus | Mode | Default target | Reference |
| --- | --- | --- | --- |
| `review` | read-only | current changes | `references/inspect.md` |
| `regression` | read-only | none | `references/inspect.md` |
| `race` | read-only | none | `references/inspect.md` |
| `edge` | read-only | none | `references/inspect.md` |
| `scope` | read-only | current changes | `references/summarize.md` |
| `summary` | read-only | current changes | `references/summarize.md` |

- `templates/report.md`: report format.
