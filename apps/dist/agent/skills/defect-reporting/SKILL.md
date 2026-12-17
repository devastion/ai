---
name: defect-reporting
description: Turn observed symptoms into reproducible bug tickets with impact, environment and evidence. Use for reporting or improving a defect report, not finding the root cause or implementing a fix.
---

# Report what someone else can reproduce

1. Separate unrelated symptoms. Name the action, visible failure and scope in
   the title. Distinguish a user report from a firsthand observation.
2. Use the [report template](assets/defect.md). Include build, environment,
   account role, starting state and the shortest known sequence. Do not claim
   steps are minimal unless tested. Mark gaps instead of inventing details.
3. Cite the requirement or control behind the expected result. If it is only
   a preference, frame the discrepancy as a question. Give actual output,
   persistence and frequency with a denominator when known.
4. Describe affected users, loss and workaround. Separate severity (harm)
   from priority (scheduling). Use project labels only when defined. Keep
   unverified causes out of the title and steps.
5. Remove identifiers, credentials and private data from evidence. Reference
   sanitized artifacts. Return a paste-ready draft and one question that
   would improve reproducibility. Do not publish it.
