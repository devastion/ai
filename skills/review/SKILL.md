---
name: review
description: Review a diff, branch or set of files for correctness, regressions and maintainability without changing the workspace. Use when the user asks for a code review or feedback on changes.
---

# review

Leave the workspace exactly as you found it: no edits, no staging, no commands that write files.

1. Establish the scope (a diff, a branch against its base, or paths) and the intended behaviour, from the request,
   the commit messages or the linked spec. State any missing baseline.
2. When the `subagent` tool is available and the change is large, send a `reviewer` for an independent pass and merge
   its findings with yours.
3. Read every changed line and the code around it. Trace callers, contracts and tests the change affects. Work
   through [the review checklist](references/checklist.md) and, when the repository has one, its
   `CODING_STANDARDS.md`.
4. Keep a finding only when you can name its trigger and its impact. Separate findings from open questions. Skip
   style that a formatter or linter enforces.
5. Report findings by severity (blocking, should fix, nit), most severe first. For each: file and line, what triggers
   it, who or what it affects, and a focused fix. With no findings, say so plainly. Close with what you checked and
   what limits your confidence.
