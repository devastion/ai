# Build focuses

Four focuses share this file: `implement`, `test`, `finish`, `todo`. Use the section that matches the prompt.

## implement

1. Follow the existing conventions and architecture.
2. Make the smallest complete change.
3. Preserve public contracts: signatures, return values, errors and side effects.
4. Validate inputs and handle errors explicitly (*Defensive Programming according to McConnell*).
5. Add regression tests (*TDD, Chicago School*).
6. Run the relevant verification commands.
7. Review the final diff against the *Definition of Done*.

## test

Improve test coverage for the target.

1. Cover expected behavior, boundary conditions, invalid inputs, failure paths and state transitions.
2. Test observable behavior, not implementation details (*TDD, Chicago School*).
3. Choose the lowest level that exercises each behavior (*Testing Pyramid*).
4. Follow the existing test conventions.
5. Run the tests.
6. Report each defect that a test exposes: the test, the input and the wrong result.

Do not change production code.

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
