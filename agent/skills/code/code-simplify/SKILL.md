---
name: code-simplify
description: Removes complexity the current requirements do not need, without changing behavior. Use when the user asks to simplify, dedupe, inline, find or remove dead code, find unused dependencies, tidy comments or find speculative code. For renames and general refactors, use code-edit.
---

# Code simplify

Remove complexity that the current requirements do not need. Keep behavior unchanged.

## Defaults

- Mode `read-only`: recommend changes. Mode `apply`, when the prompt names it, modifies files in the scope only. The focus does not change the mode.
- Never commit or push.
- The prompt can name one focus from Pointers. Read its section of the reference before you start. With no focus, use the Workflow and focus `simplify`.
- If the target is missing and the focus has no default target, report that and stop.

## Workflow

1. **Scope.** Read the target and the code it directly affects (callers, new units).
2. **Baseline (apply).** Run the project's tests, lint and type check. Record the result. If a check fails before you start, report it and continue only on code the failure does not touch.
3. **Find.** Apply the focus procedure. For each candidate, search for users: static references, dynamic loading, configuration, public exports and external entry points.
4. **Fence.** Before you remove or merge anything, state why it exists (*Chesterton's Fence*). Keep it when the reason still holds.
5. **Change (apply).** Make the smallest change. Prefer deletion and existing primitives. Make one kind of change at a time.
6. **Verify (apply).** Run the same checks as the baseline. Revert a change that breaks a check. Never weaken a check.
7. **Report.** Fill `templates/report.md`.

## Validation

Each finding has search evidence and a stated reason it exists. In mode `apply`, every change passes the baseline checks.

## Gotchas

- Prefer no change over a speculative change.
- Preserve public API, security controls and existing contracts.
- For conflicting evidence, keep the code and list it under Kept.

## Pointers

| Focus | Mode | Default target | Reference |
| --- | --- | --- | --- |
| `simplify` | read-only, apply | current work | `references/find.md` |
| `speculative-code` | read-only, apply | current work | `references/find.md` |
| `duplicates` | read-only, apply | current work | `references/find.md` |
| `dead-code` | read-only, apply | this project | `references/find.md` |
| `dependencies` | read-only | this project | `references/find.md` |
| `inline` | read-only, apply | none | `references/restructure.md` |
| `extract` | read-only, apply | none | `references/restructure.md` |
| `comments` | read-only, apply | none | `references/restructure.md` |

- `templates/report.md`: report format.
