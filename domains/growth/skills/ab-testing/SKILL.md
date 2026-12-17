---
name: ab-testing
description: Plan, audit or interpret randomized product and marketing experiments, split tests and rollout decisions. Use for variant effects, stopping rules or guardrails, not agent skill evaluations or ordinary software tests.
---

# Decide what a product experiment can establish

Write down the user behavior that should change, for whom and why. Name
the control, treatment, eligibility rule, randomization unit and exposure
event. Check for cross-device reassignment, team spillover or selection
after assignment. Match the analysis unit to the assignment design.

For planning use the [experiment record](assets/experiment.md). Pick one
primary outcome, a minimum effect worth acting on and guardrails. Define
the baseline, effect scale, power, significance level, allocation, test
method and stopping rule before looking at outcomes. Document sample size
assumptions and account for delayed conversions and recurring cycles.
When inputs are missing, give a conditional plan instead of a precise date.

For a readout, check assignment counts against the intended split, missing
telemetry, duplicates, exclusions, exposure and complete follow-up. Explain
unexpected imbalance before interpreting results. Compare groups as assigned.
For rates show counts, absolute change in percentage points and relative
lift with a nonzero baseline. Give an uncertainty interval with the method
and assumptions when data allow. Keep post-hoc slices exploratory.

Distinguish practical benefit, statistical uncertainty and guardrail costs.
A fixed-horizon test needs its planned endpoint. Use interim decisions only
with an appropriate predeclared method. State whether to continue as planned,
investigate, retain the control or consider rollout. Keep live traffic and
flags unchanged. For observational comparisons limit conclusions to association.
