---
description: Assess a change or feature and prioritize checks by user risk.
argument-hint: '[feature, diff or release]'
---

# Assess quality

Target: $@

Apply `risk-based-testing`. Default to the current diff. Identify the user
promise, baseline and highest-impact failure. Map each risk to an existing
check or a manual scenario with an observable result. Use `change-impact` if
ownership crosses modules. Run only authorized checks. Separate observed
results, reported results and untested risks. Lead with readiness for this
scope and the next check most likely to change that judgment. Do not edit.
