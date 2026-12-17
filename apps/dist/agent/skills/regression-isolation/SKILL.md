---
name: regression-isolation
description: Reduce a failure to a minimal reproducer or locate a first bad revision with Git bisect. Use for narrowing inputs, versions or environments, not explaining an already isolated cause.
---

# Find the smallest reliable difference

1. Record a [reproduction card](assets/reproduction.md). Identify the exact
   failure signature, a passing control and an independent correctness oracle.
   Distinguish an observed failure from an unverified report.
2. Pin toolchain, inputs, seed, environment and cache state. If several changed,
   cross old and new builds with old and new inputs before blaming a commit.
3. Reduce one dimension at a time. Remove halves of a sequence, then individual
   steps. Restore dependencies if the smaller input produces a different error.
   Keep the last known failing example and a nearby passing example.
4. For intermittent results, alternate controls and candidates with a fixed
   repeat budget. Record rates, order and uncertainty. Stop if the controls
   overlap too much to classify revisions. A passing retry proves little.
5. For a stable historical regression read [Git bisect](references/git-bisect.md).
   Do not execute code, create files or modify Git state without permission.

Return the minimal case, controlled differences, reproduction status, remaining
range and next discriminating observation. A boundary is not a causal explanation.
