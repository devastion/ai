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
4. Keep a finding only when it meets every criterion in
   [the checklist's reporting bar](references/checklist.md#reporting-bar). Separate findings from open questions.
   Skip style that a formatter or linter enforces.
5. Start with the verdict: correct or incorrect, one to three sentences why, and your confidence (0.0–1.0). Then
   report findings by priority, most severe first: P0 (blocking), P1 (should fix), P2–P3 (nit). For each: an
   imperative title, the priority, your confidence that it is real, `path:start-end`, and one paragraph with what
   triggers it, who or what it affects, and a focused fix. With no findings, say so plainly. Close with what you
   checked and what limits your confidence.
