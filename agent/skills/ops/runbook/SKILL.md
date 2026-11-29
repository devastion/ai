---
name: runbook
description: Writes operations runbooks with prerequisites, copy-pasteable single-action steps, verification after each step, rollback and escalation. Use when the user asks for a runbook, playbook, SOP, ops procedure, on-call guide or deployment or recovery steps.
---

# Runbook

Write a procedure that an on-call engineer can follow at 3 a.m. without interpretation.

## Defaults

- Use Markdown with these sections in order: Purpose, Prerequisites, Steps, Rollback, Escalation.
- Take commands, hostnames and paths from the source material. Escape hatch: if one is unknown, write `<PLACEHOLDER>` and list it under open questions. Never invent it.

## Workflow

1. Name the trigger and the expected end state in Purpose.
2. Prerequisites: access, tools with versions, permissions, and the checks that confirm each.
3. Steps: one action per step. Each step has the command in its own fenced block, then `Expected:` with the exact output or state, then what to do if it differs.
4. Mark irreversible steps with a warning before the command, and put a backup or snapshot step ahead of them.
5. Rollback: ordered steps that undo the change, each with a verification, plus the point after which rollback is no longer possible.
6. Escalation: who, how to reach them, after what condition or time, and what information to bring.

## Validation

Before you finish, check that:
- every step has a command block and an `Expected:` line;
- no step contains two actions;
- every variable is defined in Prerequisites or marked as a placeholder;
- the Rollback section covers every irreversible step.

## Gotchas

- Do not write "ensure that it works" or "check the logs". State the command and the expected output.
- Do not combine commands with `&&` to fit two actions into one step.
- Do not use shell state from an earlier step unless the step says to export it.
- Commands must not need editing except for marked placeholders.
- Do not omit the case where a verification fails. Say to stop or roll back.
