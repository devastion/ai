---
name: prompt-caching
description: Investigate model prompt-cache reuse, invalidation and context costs in an agent harness. Use when changing provider routing, model context or active prompt inputs, not general token reduction.
---

# Diagnose prompt-cache behaviour

1. Establish provider, API, model, reasoning level and the observed cache read/write fields. Separate recorded usage from estimates.
2. Compare otherwise similar requests. Inspect changes to system instructions, tool declarations, skill metadata, conversation prefix and compaction.
3. Treat each provider/API/model/reasoning combination as a separate cache lane. Don't assume one lane's prefix is reusable in another.
4. Label cache-read share as observed usage, not savings or guaranteed reuse. Missing cache counts are unknown, not zero.
5. Change one prompt input at a time and compare whole-task cost, including retries and subagents. A shorter prompt alone does not prove a cheaper task.
6. Report the window, denominator, missing data and competing explanations. Do not infer provider eviction or a cache miss from absent metrics.
