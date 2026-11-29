---
name: commit-message
description: Writes commit messages in the repo's style and creates focused commits, splitting files by hunk when needed. Use when the user asks to commit, write a commit message, split changes into commits, or stage and commit work.
disable-model-invocation: true
---

# Commit message

Turn the working tree into small commits with messages that explain why. The git extension's `/commit` writes messages for whole files. Use this skill when one file holds two concerns or the user wants to write the commits by hand.

## Defaults

- Inspect with `git status --short` and `git diff --stat`, then `git diff` on the files you commit.
- Stage explicit paths with `git add <path>`. Use `git add -p` when one file holds two concerns.

## Workflow

1. Group changes by purpose. One purpose is one commit. Unrelated changes (feature, fix, formatting, dependency bump) are separate commits.
2. Pick the style the way `/commit` does: Conventional Commits when more than half of the last 30 subjects use it, otherwise imperative. `check-message.py` applies the same rule.
3. Stage the paths of one group.
4. Write the message:
   - Subject, conventional style: `type(scope): imperative summary`. Imperative style: `Add X`, capitalised, no type prefix.
   - Aim for 50 characters, never more than 72, no trailing period.
   - Blank line, then a body wrapped at 72 characters.
   - Body: why the change is needed and any trade-off. The diff already shows what.
   - Breaking change in conventional style: `!` after the type or scope, plus a `BREAKING CHANGE:` footer.
5. If `CHANGELOG.md` exists, add the entry under its unreleased section in the same commit.
6. Commit, then repeat from step 3 for the next group.

## Validation

- `git diff --cached --stat` lists only the intended paths before each commit.
- `git status --short` is empty, or shows only changes you left out on purpose, after the last commit.
- `python3 scripts/check-message.py HEAD` prints `PASS` after each commit (resolve `scripts/` against this skill's directory). It detects the style, then checks the subject form, length and period, the blank line, body wrap and the `!` and `BREAKING CHANGE:` pair. Check a draft before you commit with `python3 scripts/check-message.py <file>` or `-` for stdin. Force a style with `--style conventional` or `--style imperative`.

## Gotchas

- Never run `git add -A`, `git add .` or `git commit -a`. They pick up secrets, build output and unrelated edits.
- Never amend, rebase, reset or force-push unless the user asks. A hook failure means the commit did not happen: fix the cause and create a new commit.
- Never skip hooks with `--no-verify`.
- Conventional types are `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`. Do not invent others.
- A body that restates the diff ("changed X to Y") fails the rule. State the reason.
- Pass a multi-line message with several `-m` flags or a file, not a shell string with embedded newlines.
- Do not commit files that hold secrets. Warn the user instead.
