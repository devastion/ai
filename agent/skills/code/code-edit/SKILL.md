---
name: code-edit
description: Changes code in small, verified steps. Covers new behavior, tests, type and error-handling improvements, refactors and renames. Use when the user asks to implement, test, refactor, rename, resolve TODOs, resolve merge conflicts, or improve types or error handling. To only remove complexity or dead code, use code-simplify.
---

# Code edit

Change code in small steps. Prove each step with a check that you ran.

## Defaults

- Mode `apply`: modify files in the scope only. Never commit or push.
- The prompt can name one focus from Pointers. Read its section of the reference before you start. With no focus, use the Workflow only.
- If the target is missing and the focus has no default target, report that and stop.

## Workflow

1. **Scope.** Read the target and the code it directly affects (callers, new units). Read the local conventions: naming, typing, errors and test layout.
2. **Baseline.** Find the test, lint and type check commands in `AGENTS.md`, the manifests or the task runner. Run them and record the result. If a check fails before you start, report it and continue only on code the failure does not touch.
3. **Change.** Apply the focus procedure. Make the smallest complete change. Reuse existing abstractions and dependencies. Write comments only for why, never for what. Test through real objects and assert on observable state. Use a test double only at a system boundary. Before you remove or change code, find why it exists.
4. **Verify.** Run the same checks as the baseline, then compare.
5. **Review the diff.** Run `git status --short` and `git diff HEAD`. Read each untracked file. Remove unrelated edits that you made. Keep uncommitted changes that you did not make.
6. **Report.** Fill `templates/report.md`.

For a test-first cycle in focus `implement` or `test`, use the `tdd` skill. Choose the seams that exercise the real behavior and state them in the report.

## Validation

Finish only when tests cover the change, every baseline check passes again and the diff holds no unrelated edits. Fix the code when a check fails. Never weaken, skip or delete a check or a test. When a change breaks a check, revert it, record the prerequisite and do the prerequisite first (Mikado Method).

## Gotchas

- Do not use the `implement` skill from here: it commits.
- Support each claim with evidence: `path:line`, a command result or a concrete scenario.
- A repo comment policy wins over the comment rule above.

## Pointers

| Focus | Mode | Default target | Reference |
| --- | --- | --- | --- |
| `implement` | apply | none | `references/build.md` |
| `test` | apply | none | `references/build.md` |
| `finish` | apply | current task | `references/build.md` |
| `todo` | apply | none | `references/build.md` |
| `types` | apply | none | `references/harden.md` |
| `errors` | apply | none | `references/harden.md` |
| `refactor` | apply | none | `references/restructure.md` |
| `rename` | apply | none | `references/restructure.md` |
| `conflicts` | apply | current merge conflicts | `references/conflicts.md` |

- `templates/report.md`: report format.
