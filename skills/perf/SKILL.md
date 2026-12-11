---
name: perf
description: Make code faster or lighter by measuring a baseline, profiling to find where the time or memory goes, and changing one thing at a time with before and after numbers. Use when the user asks to speed something up, reduce memory, latency, bundle size or startup time, or find why it is slow.
---

# perf

Every claim of "faster" in the report carries a measured number; a change without a number is a guess.

1. Pin the target: the operation, its input size, the metric (wall time, p95 latency, peak memory, bundle bytes,
   allocations) and the goal the user wants, or "as much as reasonable" when none is given. Done when you can state
   them in one line.
2. Build a benchmark that runs the operation the same way every time (for the baseline and candidate runs and their
   statistics, follow [benchmark-comparison](../benchmark-comparison/SKILL.md)): an existing benchmark or script when the project
   has one, otherwise a small script outside the source tree (a temporary directory) that warms up, runs enough
   iterations to be stable, and prints the median and spread. Run it at least three times. Done when the spread is
   small enough that the expected gain would stand out; record the baseline.
3. Profile before changing code: the language's profiler (`node --cpu-prof`, `py-spy`, `cProfile`, `perf`, browser
   devtools), query plans (`EXPLAIN ANALYZE`) or a bundle analyser. Done when you can name the few functions, queries
   or modules that take most of the cost, with their share.
4. Change one thing, aimed at the biggest share: an algorithm or data structure, repeated work, N+1 queries, missing
   indexes, blocking I/O, needless copies or allocations. Keep behaviour identical; run the tests after each change.
5. Re-run the benchmark the same way. Keep the change when it beats the spread; revert it when it does not, and say
   so. Repeat steps 3 to 5 until the goal is met or the remaining cost is spread thin.
6. Report a table of baseline and result per kept change (metric, median, spread, runs), the machine and input used,
   what you tried and reverted, and what remains unmeasured (other inputs, production load). Remove the temporary
   benchmark unless the user wants it kept.
