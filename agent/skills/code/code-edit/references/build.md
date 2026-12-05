# Build focuses

Four focuses share this file: `implement`, `test`, `finish`, `todo`. Use the section that matches the prompt.

## implement

1. Follow the existing conventions and architecture.
2. Make the smallest complete change.
3. Preserve public contracts: signatures, return values, errors and side effects.
4. Validate inputs and handle errors explicitly (*Defensive Programming according to McConnell*).
5. Add tests for the new behavior at the least costly boundary that proves it (*TDD, Chicago School*; the `write-tests` skill).
6. Run the relevant verification commands.
7. Review the final diff against the *Definition of Done*.

## test

Add the tests the target needs. Use the `write-tests` skill to choose the behaviors and the boundary for each.

1. List the behaviors that the requirement, the public contract or a named risk justifies: expected behavior, the boundary conditions and failure paths callers rely on, state transitions, and risks such as security, data loss, concurrency or a past regression. Skip behaviors that existing tests already prove.
2. Test observable behavior, not implementation details (*TDD, Chicago School*).
3. Test each behavior once, at the least costly level that exercises it (*Testing Pyramid*).
4. Follow the existing test conventions.
5. Run the tests.
6. Report each defect that a test exposes: the test, the input and the wrong result.

Do not change production code. Add no speculative case: excess cases slow every later product change.

## finish

1. Find the outstanding work: incomplete implementations, stubs, and failing checks that relate to the task.
2. Resolve incomplete implementations and relevant failures.
3. Verify each acceptance criterion with a check. Name the criterion and the evidence.
4. Report anything that you could not complete.

When you cannot identify the task, report that the task is missing and stop.

Do not expand the scope.

## todo

Inspect the TODO and FIXME comments in the target.

1. List each item with `path:line` and its text.
2. For each item, read the code and history around it to learn why the comment exists (*Chesterton's Fence*).
3. Resolve each item where the intended behavior is clear. Remove the comment when you resolve the item.
4. Keep the unresolved items. State what blocks each one.
5. Verify each resolved item with a check.

Do not implement speculative changes.
