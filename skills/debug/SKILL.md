---
name: debug
description: Find and fix the cause of a bug, failing test, crash, error or broken build by reproducing it and tracing the first failing step. Use when something is broken or behaves unexpectedly.
---

# debug

1. Reproduce before editing. Record the smallest failing command or input, the environment, and expected versus
   actual behaviour. If you cannot reproduce it, report what you tried and what evidence is missing.
2. Trace backward from the symptom to the first step where behaviour diverges from what it should be. Read the code
   and configuration responsible; add temporary logging when reading is not enough.
3. Form one hypothesis at a time and test it with a focused check. Discard it when the evidence disagrees.
4. When a dependency is implicated, read its installed source and compare suspect files with the version the lockfile
   pins before changing versions or reinstalling.
5. Fix the cause, not the symptom: the smallest change at the source. For generated output, fix the generator and
   regenerate. Keep failing checks as strict as they are; a test that fails correctly stays as written.
6. Rerun the original reproduction and the relevant suite. Remove temporary logging.
7. Report the cause, the first failing step and its evidence, the fix, what you ran and what remains unverified.
