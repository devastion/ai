---
name: docs-write
description: Writes and updates documentation, minimal working examples and technical specifications that match the code. Use when the user asks to update docs, write a README or guide, create a minimal example or write a spec or requirements.
---

# Docs write

Write documents that match the code. Check every fact against the source.

## Defaults

- Mode `apply`: write only the files that the focus names. Never commit or push.
- The prompt can name one focus from Pointers. Read its reference and `references/style.md` before you start. With no focus, use focus `docs`.
- Page types (Diátaxis): give each page one type (tutorial, how-to guide, reference or explanation). Report pages that mix types as open items. Move content only when the project already separates page types.
- Requirements: write each in one EARS pattern (ubiquitous, event-driven, state-driven, optional feature, unwanted behavior).
- If the target is missing, report that the target is missing and stop.

## Workflow

1. **Scope.** Read the target and the code it directly affects (callers, new units). Read the project's existing documents for structure, tone and file location.
2. **Read the source.** Check each command, path, flag, option and name against the code or the configuration. Use the project's own terms. Read `GLOSSARY.md` when it exists.
3. **Write.** Apply the focus procedure and `references/style.md`. Define each internal term at first use and show one concrete example for each abstract rule. Keep documents as plain text in the repository, next to the code that they describe.
4. **Verify.** Run each documented command that you can run. Compare the rest with the source. Check links the way you check code.
5. **Review the diff.** Run `git status --short` and `git diff HEAD`. Read each untracked file. Remove unrelated edits that you made. Keep uncommitted changes that you did not make.
6. **Report.** State the changed files, the verified facts and what remains open.

## Validation

Proceed to the report only when each documented command ran or is listed as unverified, and each fact matches the source.

## Gotchas

- Support each claim with evidence: `path:line` or a command result.
- A project style guide wins over `references/style.md`.

## Pointers

Read `references/style.md` for every focus.

| Focus | Mode | Default target | Reference |
| --- | --- | --- | --- |
| `docs` | apply | none | `references/docs.md` |
| `example` | apply | none | `references/example.md` |
| `spec` | apply | none | `references/spec.md` |

- `templates/spec.md`: spec skeleton for focus `spec`.
