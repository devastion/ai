---
name: risk-based-testing
description: Prioritize smoke and regression checks or assess release readiness under a time budget. Use for deciding what to run or defer, not designing a single assertion or locating a bad commit.
---

# Choose checks that change the decision

1. Identify the candidate, baseline, affected users, decision and available
   time. Record mandatory release gates before making tradeoffs.
2. Trace the changed promise through its consumers. Include an unchanged path
   that shares the same state. Describe each failure as a user consequence,
   including how many people could see it and whether recovery is possible.
3. Fill the [regression matrix](assets/regression.md). Rank by impact,
   exposure and likelihood. Explain uncertainty instead of inventing scores.
   Prioritize irreversible loss even when the path is rare.
4. For smoke, pick fast prerequisites and one end-to-end observation of the
   critical task. For regression, add checks for distinct failure modes,
   old data and recovery. Remove a duplicate only if another check observes
   the same outcome. State what the budget leaves out.
5. Credit a result only for the build, inputs and environment it exercises.
   Separate failed, blocked, skipped, stale and unrun checks. A failed gate
   blocks release. Missing evidence is not a pass. State which observation
   would change the recommendation. This assessment does not authorize runs.
