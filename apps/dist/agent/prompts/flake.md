---
description: Compare passing and failing attempts of an intermittent test.
argument-hint: '[test, run IDs or failure logs]'
---

# Triage a flaky test

Runs: $@

Apply `flaky-test-analysis`. Use current evidence if no runs are named. Group
attempts by failure signature and comparable environment. Give denominators,
confounders, the leading explanation and a bounded experiment with predictions.
If the evidence cannot establish flakiness, say why. Do not change retries,
quarantine tests or rerun without permission.
