---
name: naming-review
description: Reviews and scores the names of files, directories, variables, functions and types, and reports weak names with evidence. Use when the user asks to review or score naming, find unclear or misleading names, check naming conventions, or audit file names. To apply one known rename, use code-edit.
---

# Naming review

Score names against a fixed rubric and report the weak ones with evidence. Read-only unless the prompt says apply.

## Defaults

- Target: the current changes, staged and unstaged. A path, range or project in the prompt replaces it. Focus `score` and `files` default to the whole project.
- The prompt can name one focus from Pointers. Read its reference before you start. With no focus, use `review`.
- Mode `read-only` never modifies files, commits or pushes. Mode `apply` renames only the findings the prompt or the user approves.
- If the target is missing and the focus has no default target, report that and stop.

## Workflow

1. **Collect.** List the names in scope: from `git diff HEAD` for changes, or by reading the files. Read each file in full. Read the repo rules first (`AGENTS.md`, `CONTRIBUTING.md`, lint config). They override the language defaults in `references/conventions.md`.
2. **Score.** Score each name 0 to 10 on the dimensions of `references/rubric.md`. Judge a name by what the code does, not by how it looks. Compute the weighted score per file and for the target.
3. **Select.** Keep names that score 6 or lower, or that break a repo rule. Group repeated problems into one finding. Report at most about 15 findings, worst first.
4. **Apply (apply mode only).** Rename one finding at a time with the rename steps of the `code-edit` skill. Flag any public API, serialized name or file path before you change it. Run the project checks after the batch.
5. **Report.** Fill `templates/report.md`.

## Validation

Before you report, check that each finding has `path:line`, the dimension it fails, evidence from the code and a concrete suggested name. Check that the score table adds up to the weights.

## Gotchas

- Skip rules that a linter or formatter already enforces (ruff N, clippy, golint, oxlint).
- Do not rename a public API, an exported symbol or a persisted name without flagging the break.
- A short name is fine in a small scope (`i`, `err`, `ctx`). Judge length against scope.
- The domain vocabulary of the repo wins over a generic synonym. Check `GLOSSARY.md` and existing usage first.
- Report a score you computed from names you read. Do not guess names you did not open.

## Pointers

| Focus | Mode | Default target | Reference |
| --- | --- | --- | --- |
| `review` | read-only, apply | current changes | `references/rubric.md` |
| `score` | read-only | this project | `references/rubric.md` |
| `files` | read-only, apply | this project | `references/conventions.md` |

- `references/conventions.md`: naming conventions per language, files and directories.
- `templates/report.md`: report format.
