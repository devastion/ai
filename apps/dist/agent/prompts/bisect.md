---
description: Isolate the first bad revision without switching the user's checkout.
argument-hint: '<good revision, bad revision, symptom and proposed check>'
---

# Locate the regression boundary

Regression: $@

Load `regression-isolation` and its Git bisect reference. Establish the exact
predicate, history range, isolated worktree, resource budget and cleanup plan.
Get explicit approval before creating a worktree or running historical code.
Keep execution with the operator; never ask a child to switch revisions.
If authorized, give `historian` the resulting log and parent diffs for analysis.
Return the first bad change or remaining candidates, skips and causal evidence.
