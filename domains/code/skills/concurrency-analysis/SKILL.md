---
name: concurrency-analysis
description: Analyze interleavings, lost updates, deadlocks, cancellation and ownership in concurrent or asynchronous code. Use when correctness depends on event order, not generic latency or sequential debugging.
---

# Make ordering explicit

1. Name the shared resource, its owner and the invariant, such as one terminal
   outcome per request. Separate obligations to prevent wrong results from
   obligations to eventually finish.
2. Map actors, reads, suspension points, writes and release actions. Draw only
   guaranteed order edges. A timestamp or source order across tasks is not a
   synchronization guarantee. Use the [schedule](assets/schedule.csv) format.
3. Construct the shortest legal violating schedule and a control that differs
   by one ordering. If none is established, say which missing edge matters.
4. Use the [lifecycle checklist](references/lifecycle.md) for cancellation,
   listener cleanup and shutdown. Choose the narrowest owner that can enforce
   the invariant across all writers, including error paths.
5. Describe a deterministic check using barriers or controlled completions.
   Do not run probes or edit unless authorized. Report remaining starvation,
   throughput or recovery costs of the correction.
