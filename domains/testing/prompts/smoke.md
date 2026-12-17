---
description: Check whether the core user journey works on a given build.
argument-hint: '[build, feature and time budget]'
---

# Smoke check

Target: $@

Apply `risk-based-testing`. Default to the current build. Choose the fewest
fast checks that establish startup, the core user task and its observable
result. Stop at a failed prerequisite and mark dependent checks blocked.
Give setup, steps, pass criteria and a stop condition. Run only authorized
checks. Report what actually ran and what this smoke check cannot rule out.
