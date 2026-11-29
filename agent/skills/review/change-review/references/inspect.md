# Inspect focuses

Four focuses share this file: `review`, `regression`, `race`, `edge`. Use the section that matches the prompt.

## review

1. Check correctness, error handling, resource cleanup, security and backward compatibility.
2. Check that tests cover success, failure and boundaries of the changed behavior.
3. Check for unnecessary complexity, duplication and scope creep.
4. Run the Standards and Spec axes from `SKILL.md`.

## regression

Target: the change that may have broken earlier behavior.

1. State the previous behavior and the current behavior. Use `git show` and `git log -p` on the changed files.
2. Identify the affected callers.
3. Identify the missing test coverage that let the regression through.

## race

1. List shared state, locks, async boundaries and ordering assumptions.
2. Look for atomicity violations, deadlocks, lost updates and check-then-act gaps.
3. Support each finding with a concrete interleaving of steps and the resulting state.

## edge

1. Consider empty inputs, invalid states, limits, failures and unexpected interactions.
2. Give a concrete input or scenario for each case, and the wrong result it causes.
