---
name: acceptance-criteria
description: "Write or review issue acceptance criteria as numbered, observable, checkable conditions. Use when drafting an issue's AC list or judging whether a criterion can be verified."
---

# Acceptance criteria

- Number from `AC-1` with no gaps. Each line is `- [ ] AC-n: <condition>`.
- Name an observable result: a command's exit code, an output, a file state or
  a UI behavior. "Works well" is not checkable.
- Give each criterion one check. If two checks are needed, split the criterion.
- Put the check command in `## Verification plan`, with the exact command.
- Do not add criteria the issue does not need. Do not remove one to pass.
