---
description: Edit the specified code to remove unnecessary complexity while preserving behavior.
argument-hint: '<file, symbol or precise change scope>'
---

# Simplify the specified code

Edit scope: $@

Apply `safe-refactoring`, loading it if not already present. Require an explicit,
unambiguous target and the skill before editing. Inspect existing work first;
preserve unrelated changes and do not stage or commit. For a staged target,
base scope on the index but edit only the working tree; stop if overlapping
edits make safe separation uncertain.

Make the smallest worthwhile simplification. Keep public behavior, validation,
error handling and lifecycle intact. Do not fix unrelated bugs or expand scope.
If nothing improves, explain why and leave it alone. Follow project rules for
checks. Report the reduction, behavior preserved and verification limits.
