---
name: performance-investigation
description: Diagnose latency, throughput, memory, startup or resource regressions from measurements. Use for bottleneck analysis and benchmark interpretation, not speculative cleanup.
---

# Establish what changed and where time or resources go

1. Define the user-visible metric, unit, desired direction, workload and target.
   Distinguish cold start from steady state and per-request latency from total
   throughput. Ask for the missing workload or baseline if it changes the answer.
2. Prefer existing traces, profiles and benchmark results. Run a workload only
   when authorized and bounded. Avoid production traffic, paid services and
   sensitive data. Without comparable measurements, return a measurement plan
   rather than a speedup claim.
3. Match builds, input size, concurrency, cache state, warmup and hardware.
   Interleave repeated runs when practical. Keep failures and slow samples
   visible; faster responses caused by dropped work are not an improvement.
4. Identify the dominant cost on the critical path. Distinguish queueing, CPU,
   allocation, I/O and external waits. Do not sum overlapping spans. Estimate
   how much the proposed change could save before optimizing it.
5. Isolate one variable. Compare equivalent work and check correctness, error
   rate, tail behavior and resource trade-offs. Report the observed spread and
   whether the difference is distinguishable from ordinary variation.
6. Before reporting or acting on a number you measured, answer the
   [benchmark checklist](references/benchmark-checklist.md). Say when you
   could not name what limits it.

## Avoid misleading aggregates

Normalize throughput by completed successful work per unit time. Compare tails
at equal offered load and record timeouts, including work omitted from samples.
For memory, separate allocation churn from a rising retained baseline after
comparable collections. For overlapping spans, remove the proposed cost from
the timeline and recompute the longest path before predicting a gain.

## Comparing existing samples

For paired, nonnegative measurements in one unit, the optional Python 3 helper
reads CSV from standard input. See [example data](assets/samples.csv) for the
format. From the skill directory, with approved local data:

```sh
python3 scripts/compare.py < /path/to/samples.csv
```

It reports counts, medians, ranges and the relative change in medians. A positive
change means a larger value, not necessarily better performance. It does not
run benchmarks, estimate tail percentiles or establish statistical significance.
Use the project's benchmark tooling for those questions.
