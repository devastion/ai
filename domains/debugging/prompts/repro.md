---
description: Reduce a reported failure to a repeatable example without fixing it.
argument-hint: '<symptom, input or issue>'
---

# Minimize a failure

Failure: $@

Ask for a symptom if none was supplied. Load `regression-isolation` and ask
`test-designer` for a discriminating control. Pin the environment and distinguish a report from
an observation. Reduce inputs one dimension at a time, keeping a passing control
and the original failure signature. Ask before running anything or writing files.
Give setup, steps, expected vs actual, frequency and remaining unknowns.
