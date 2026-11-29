---
name: code-investigate
description: Answers questions about a codebase with evidence from the code, read-only. Use when the user asks to find an implementation, find usages, explain code, trace a path, explore a repository, list project commands, explain configuration, or ask why code exists.
---

# Code investigate

Answer a question about the code with evidence from the code. Read-only: never modify files, commit or push.

## Defaults

- Without a named focus, follow the Workflow and read no reference.
- The prompt can name one focus. Read the matching reference before you start.
- If the target is missing and the focus has no default target, report that and stop.

## Workflow

1. **Scope.** Read the target and the code it directly affects (callers, new units). Stay inside it unless the focus widens the scope.
2. **Search.** Start with exact identifiers. Read only the parts of files that you need.
3. **Follow.** Follow imports and references one level at a time until the question is answered.
4. **Answer.** Use the shape below. Start with the conclusion (BLUF). When nothing is found, say so under Unknown.

### Answer shape

1. **Bottom line**: one to three sentences that answer the question.
2. **Evidence**: `path:line` with one short reason each. Put the most important item first.
3. **Relations**: `A -> B` chains with the linking symbol, when the focus asks for them.
4. **Unknown**: what you could not find or verify.

Omit an empty section.

## Validation

Before you answer, check that each claim rests on a file you read or a command you ran. In focus `usage`, `dive-deeper` and `invariants`, also name the callers and dependents that a change to the target would reach.

## Gotchas

- Do not call code needless before you find why it exists (focus `why`).
- Do not expose secret values in config answers. Name the variable or key only.
- Do not list a project command as working unless you ran it with a help flag or dry run. Otherwise list it as unverified with its source `path:line`.
- Mark each inference as inferred. Label claims as fact or assumption in focus `explore`.

## Pointers

| Focus | Mode | Default target | Reference |
| --- | --- | --- | --- |
| `locate` | read-only | none | `references/locate.md` |
| `usage` | read-only | none | `references/locate.md` |
| `commands` | read-only | this project | `references/locate.md` |
| `config` | read-only | this project | `references/locate.md` |
| `explore` | read-only | this repository | `references/understand.md` |
| `explain` | read-only | none | `references/understand.md` |
| `trace` | read-only | none | `references/understand.md` |
| `why` | read-only | none | `references/understand.md` |
| `dive-deeper` | read-only | current task | `references/understand.md` |
| `invariants` | read-only | none | `references/understand.md` |
