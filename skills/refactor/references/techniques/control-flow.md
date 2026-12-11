# Conditional logic

## Decompose Conditional

Name a coherent predicate or branch body. Extract one piece at a time and invoke it at the original evaluation point. Verify which predicates and branches run on success and failure, especially short-circuited checks and exceptions.

## Consolidate Conditional Expression

Combine conditions when their branches have equivalent results and effects. Join the predicates using the original evaluation order and short-circuit rules. Check which effects or errors occur when each predicate is true, false, or fails.

## Replace Nested Conditional with Guard Clauses

Pull a terminating branch forward so the normal path can run without nesting. Convert one branch at a time, keeping prerequisites, exception boundaries, and cleanup around the same work. Exercise an input with multiple potential failures and check which one wins, what runs, and what cleanup still occurs.

## Replace Conditional with Polymorphism

Consider this when operations repeat the same variant dispatch and variants share a stable contract. Compare a single dispatch table first. Keep variant selection at its existing boundary, move one operation at a time, and check every supported variant and the fallback, including errors and effects.
