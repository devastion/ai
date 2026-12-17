---
description: Reduce a reported failure to a repeatable example without fixing it.
argument-hint: '<symptom, input or issue>'
subagents: [test-designer]
inherit_context: true
---

# Minimize a failure

Failure: $@

Load `regression-isolation`. Pin the environment and distinguish a report from
an observation. Reduce inputs one dimension at a time, keeping a passing control
and the original failure signature. Ask before running anything or writing files.
Give setup, steps, expected vs actual, frequency and remaining unknowns.
