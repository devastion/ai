---
name: implement
description: Carry out an approved plan or a scoped change step by step, verifying each step and reporting deviations. Use when the user asks to build, add or change code and the design is settled.
---

# implement

1. Read the plan or request and the code it touches. Match the surrounding style, naming and structure. If a step is
   ambiguous or the code contradicts the plan, ask before choosing.
2. For each step, in order:
   1. Make the smallest change that meets it. Keep every changed line traceable to the request; leave unrelated code
      as it is and mention problems you notice.
   2. Run the step's check. A step is done when its check passes, not when the code is written.
   3. When a check fails, find the cause before changing anything else. When the plan turns out wrong, stop and report
      the deviation with a proposed adjustment.
3. Run the `deslop` skill on your change, which also removes the imports, variables and functions it made unused.
4. Run the project's full verification (its lint, type and test commands) and read the final diff for unintended
   edits.
5. Report what changed and why, what you ran, what it established, and what remains unverified. Distinguish a passing
   suite from a runner that found no tests.
