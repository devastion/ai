---
name: session-report
description: Reports the state of the current work with evidence, bottom line first. Use when the user asks for status, next step, handoff, lessons for AGENTS.md, to continue or resume the task, to verify against requirements, or to run the checks.
---

# Session state

Report the state of the work with evidence. Give the answer first: start with the conclusion, group supporting points under one governing statement and order them by importance.

## Defaults

- Mode `read-only` for every focus except `continue` and `learn`. Focus `continue` modifies files in the scope. Focus `learn` edits `AGENTS.md` only after approval.
- Never commit or push.
- The prompt can name one focus from Pointers. Read its section of the reference before you start. With no focus, use focus `status`.

## Workflow

1. **Scope.** Take the task from the conversation, the plan and the uncommitted diff. The scope is the task and the code it directly affects (callers, new units).
2. **Observe.** Run `git status --short` and `git diff HEAD`. Read each untracked file that relates to the task.
3. **Apply the focus.** Follow its section of the reference.
4. **Answer.** Fill `templates/report.md`. Put the bottom line first.

## Validation

Call a requirement done only when a check that you ran in this session proves it. Before any claim of success, name the command, show its exit status and quote the line that proves the claim. A check from an earlier session or another agent counts only when you ran it again.

## Gotchas

- Support each claim with evidence: `path:line`, a command result or a concrete scenario.
- Mark an inference as inferred and name the check that would confirm it.

## Pointers

| Focus | Mode | Default target | Reference |
| --- | --- | --- | --- |
| `status` | read-only | current task | `references/state-report.md` |
| `next` | read-only | current task | `references/state-report.md` |
| `verify` | read-only | original requirements | `references/state-report.md` |
| `check` | read-only | current changes | `references/state-report.md` |
| `continue` | apply | current task | `references/continue-handoff-learn.md` |
| `handoff` | read-only | current task | `references/continue-handoff-learn.md` |
| `learn` | apply | current session | `references/continue-handoff-learn.md` |

- `templates/report.md`: answer format.
