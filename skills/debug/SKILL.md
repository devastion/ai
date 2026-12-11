---
name: debug
description: Find and fix the cause of a bug, failing test, crash, error or broken build by reproducing it and tracing the first failing step. Use when something is broken or behaves unexpectedly, including a failing CI run.
---

# debug

1. Reproduce before editing. Record the smallest failing command or input, the environment, and expected versus
   actual behaviour. If you cannot reproduce it, report what you tried and what evidence is missing.
   - Failed in CI (GitHub Actions): run `bash <this skill's directory>/scripts/ci-logs.sh [--pr <number|url> |
     --run <id> | --commit <ref>]` (default: HEAD's runs). It prints each failed job and step with its log tail. Then
     run the failing step's command locally; a failure only CI shows usually comes from its environment (versions,
     variables, a clean checkout, the OS), so compare those next.
2. Trace backward from the symptom to the first step where behaviour diverges from what it should be. Read the code
   and configuration responsible; add temporary logging when reading is not enough.
   - Worked at a known earlier commit, and reading does not show the cause: find the first bad commit with
     [git-regression-tracing](../git-regression-tracing/SKILL.md), then come back to its diff.
3. Form one hypothesis at a time and test it with a focused check. Discard it when the evidence disagrees.
4. When a dependency is implicated, read its installed source and compare suspect files with the version the lockfile
   pins before changing versions or reinstalling.
5. Fix the cause, not the symptom: the smallest change at the source. For generated output, fix the generator and
   regenerate. Keep failing checks as strict as they are; a test that fails correctly stays as written.
6. Rerun the original reproduction and the relevant suite. Remove temporary logging.
7. Report the cause, the first failing step and its evidence, the fix, what you ran and what remains unverified.
