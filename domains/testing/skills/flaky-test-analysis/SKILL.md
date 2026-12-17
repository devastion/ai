---
name: flaky-test-analysis
description: Compare inconsistent outcomes of the same automated test across runs, retries, seeds or workers. Use for test reliability triage, not a consistently failing assertion or a production incident.
---

# Separate test instability from product failures

1. Pin test identity, revision and failure signature. Tabulate first attempts
   separately from retries. Preserve run order, seed, shard, worker count,
   versions, environment and fixture state where known.
2. Compare like with like. Report failures over attempts per group, skipped
   runs separately and missing fields explicitly. Retries selected by failure
   are not an independent sample. A passing retry does not erase the failure.
3. Contrast hypotheses: leaked state predicts order dependence; a race predicts
   sensitivity to completion order; resource limits predict correlation with
   load. Distinguish runner errors from assertion failures. Consider a genuine
   intermittent product defect alongside test or infrastructure causes.
4. Choose one variable to cross between passing and failing conditions. Hold
   the others fixed, alternate control and candidate, cap runs and time, and
   say which outcome weakens each hypothesis. Run only with permission.
5. Return the evidence, confidence and next discriminating observation. Do not
   prescribe sleeps, retries or quarantine as proof of a fix. Use
   `root-cause-analysis` when a specific divergence is established.
