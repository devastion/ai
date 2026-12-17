---
name: exploratory-testing
description: Plan or conduct a time-boxed hands-on exploration of a product flow, adapting probes to observations. Use for discovery sessions, not scripted suite selection, visual critique or debugging a known failure.
---

# Explore one risk at a time

1. Write a [charter](assets/charter.md) with one question, a safe target,
   test data, limits and a stop condition. Without access or authorization,
   provide the charter only. Never use live customer data or cause real charges.
2. Establish a normal path and an independent way to see its effects, such as
   reopening a saved record. Record the starting state so it can be restored.
3. Change one dimension: order, interruption, repetition, data size, role or
   navigation. Compare what the screen says to what survived a reload. Use
   surprises to pick the next probe rather than exhausting a checklist.
4. On an anomaly preserve the shortest observed sequence, environment and
   sanitized evidence. Replay only within the budget and permissions. Label a
   surprising result with no agreed expectation as a question, not a bug.
5. Stop on risk, time or attempt limits. Restore only disposable state you
   created, within scope. Summarize actual coverage, open questions and a
   follow-up charter. Hand confirmed symptoms to `defect-reporting`.
