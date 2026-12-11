---
name: tests
description: Plan, write, fix or review automated tests, including flaky tests and test-first (TDD) work. Use when tests themselves are the subject, such as adding coverage, designing a suite, diagnosing a flaky test or working test-first.
---

# tests

Follow the user's and the project's instructions on when a new test needs approval. When approval is required,
propose each test by naming the behaviour it verifies or the regression it catches, and wait.

1. Read the project's existing tests and runner before writing: reuse its framework, helpers, fixtures and naming.
2. Choose the scope: the smallest level that exercises the behaviour through its public interface. Test behaviour,
   not implementation details; mock only what is slow, nondeterministic or outside the process.
3. Write each test as arrange, act, assert, with one behaviour per test and a name that states it. Assert on the
   result a user of the code would see.
4. Watch every new test fail for the right reason before trusting it: break the code or run it before the fix. A test
   that never failed proves nothing.
5. For a flaky test, find the source of nondeterminism (time, ordering, shared state, network, races) and remove it.
   Raising timeouts or adding retries hides the cause.
6. Run the affected suite and report the counts. Distinguish a passing suite from a runner that found no tests.

## Test-first mode

When the user asks for TDD or test-first work, loop **red, green, refactor**: write one failing test for the next
behaviour, write the least code that makes it pass, then clean up with the suite green. Repeat per behaviour.
