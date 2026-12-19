---
name: red-green
description: 'Test-first change for behavior: run the tests before editing, write a failing test for the new behavior, then make it pass. Use when implementing or fixing a behavior that has or can have a test.'
---

# Red, green

1. Run the relevant test command first and record its result. A red baseline
   must be explained before you continue.
2. Write the smallest test that states the new behavior. Run it and confirm it
   fails for the expected reason.
3. Make the smallest change that passes it. Run the test again.
4. Run the wider suite the plan names. Do not weaken or skip a test to go green.

Skip only for pure documentation or formatting changes, and say so.
