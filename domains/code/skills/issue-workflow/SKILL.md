---
name: issue-workflow
description: 'Run one /issue from idea to integrated change: issue, isolate, plan, implement, verify, feedback, integrate. Use when working inside an issue worktree or deciding the next /issue stage.'
---

# Issue workflow

Each stage has one owner. The issue record in the feature store is the spec;
AGENTS.md and docs/decisions hold lasting knowledge. Do not mix them.

1. **Issue**: write acceptance criteria as `- [ ] AC-n: <observable condition>`
   and a `## Verification plan`. `/issue` refuses to continue without them.
2. **Isolate**: pi creates a worktree and an `issue/N-slug` branch. Work only there.
3. **Plan**: numbered steps that a smaller model can execute without decisions.
4. **Implement**: one step at a time, using `red-green` for behavior changes.
5. **Verify**: each criterion gets a check run in this turn and a result, per
   `evidence`.
6. **Feedback**: record outcome, follow-ups and at most two knowledge updates.
7. **Integrate**: fast-forward the main checkout after your confirmation.
   Pi never pushes.

Stop and report when a step is blocked. Do not change the criteria to pass.
