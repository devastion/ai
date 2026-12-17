---
description: Identify changes outside the stated intent and propose a clean split.
argument-hint: '<intent and optional diff scope>'
---

# Check change scope

$@

Establish the intended behavior and comparison. If intent is missing, ask
for it. Separate staged, unstaged and untracked evidence. Inspect significant
hunks and trace necessary dependencies, including tests and build inputs.
Treat churn, renames, formatting and dependency changes as clues.

Group changes under Keep, Split or Justify. Explain each uncertain or
unrelated hunk with its location. Recommend the smallest coherent split and
ordering constraints. Do not edit, stage, revert or commit.
