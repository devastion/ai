---
name: safe-refactoring
description: Preserve observable behavior when extracting, merging, moving or simplifying existing code. Use for structural changes with multiple callers, side effects or subtle error handling, not intentional behavior changes.
---

# Change structure without changing behavior

1. Bound the target and find its callers, exports and existing tests. Establish
   the behavior callers rely on before deciding what looks redundant. Preserve
   unrelated edits and distinguish source files from generated output.
2. Compare success, empty input, failure and cancellation paths as applicable.
   For several similar implementations, use the [behavior matrix](assets/behavior-matrix.md)
   in your response or working context. Similar syntax is not evidence that the
   same policy should own both paths.
3. Choose the smallest structural change that removes a real burden. Prefer
   deleting an unnecessary layer to introducing a configurable replacement.
   Keep ownership of resources and lifecycle explicit.
4. Preserve signatures, validation, defaults, error identity, evaluation order,
   side effects and cleanup. Check for eager work replacing lazy work, changed
   binding or identity, and rejected promises replacing synchronous throws.
   If a bug surfaces, separate its correction from the refactor.
5. Update affected references within scope. Compare the same cases before and
   after using existing evidence and authorized checks. Stop if equivalence
   requires a product decision or a change outside the requested boundary.

Deduplicate knowledge, not look-alike code. Unify rules, constants or schemas
that must change together. Do not merge code paths that change for different
reasons. Extract a shared helper only after three real uses, not two.

For callback extraction, track the receiver and the exact function used to
unsubscribe. For asynchronous moves, compare throw versus rejection and when
cleanup runs relative to settlement. When sharing code would require flags for
each caller's distinct failure policy, extract only the common computation.

Report what became simpler, which behavior was preserved, checks actually run
and any remaining uncertainty. Leave the code unchanged if no clear improvement
survives the comparison.
