---
description: Design a reproducible benchmark before optimizing.
argument-hint: '<workload, metric and comparison>'
---

# Design a benchmark

Workload: $@

Apply `performance-investigation`. Define equal successful work, setup, warmup,
cache state, interleaving, sampling, resource caps and a decision threshold.
Specify how failures and outliers will be recorded. Ask `test-designer` to
challenge the correctness oracle only when authorized. Return a runnable plan
and results schema, not fabricated measurements. Do not run the benchmark.
