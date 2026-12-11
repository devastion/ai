---
name: benchmark-comparison
description: Measure whether a change made something faster, slower, smaller or cheaper by comparing a baseline and a candidate on the same workload, for startup time, latency, throughput, memory or token use. Use when the user asks whether a patch improved performance or whether two benchmark results are comparable.
---

# benchmark-comparison

Get approval before any run that costs money or reaches outside the agreed scope.

1. Fix the comparison: the baseline and candidate revisions, the metric and its unit, the workload and inputs, the
   runtime and configuration. Use the project's own benchmark when it has one, and confirm both versions do the same
   useful work. Done when every item is written down.
2. Decide what stays fixed, what counts as warmup, and whether you measure cold or warm runs; never mix them in one
   sample set. For model calls, record the model, its settings and which token counts you measure.
3. Run both sides the same number of times within the agreed budget, alternating baseline and candidate when you can,
   and never timing both at once on shared resources. Build each side in its own directory so caches and output do not
   leak between them.
4. Compute a central value and spread per side (for example median and range), and the absolute and relative
   difference. Done when you can say whether run-to-run variation or a known mismatch could explain the difference;
   with too few comparable samples, the result is inconclusive.
5. Report the exact commands, revisions, conditions and sample counts per side, the numbers from step 4, excluded
   samples and why, and keep measured effects apart from explanations inferred from code.
