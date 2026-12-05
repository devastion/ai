---
name: improvement-eval
description: "Evaluate candidate improvements to documentation, agent harness, human coaching or this plugin against a versioned baseline, enforce regression gates and prepare authorized release or rollback proposals."
---
# Evidence-gated improvement

Read [evaluation protocol](references/protocol.md). Choose a concrete hypothesis from retrospective feedback. Freeze baseline version/revision, candidate diff, task set, environment, model/settings where relevant, metrics and acceptance thresholds before running. Keep eval data, graders and policy outside ordinary candidate write scope. Prefer one change at a time. Use held-out tasks and identical conditions; avoid cherry-picking and grader leakage. If only one or no run, state limitations; never invent metrics or improvement.

Run deterministic checks first, then behavioral evaluations on representative tasks when actual runtime is available. Compare paired runs, record sample size, uncertainty, costs and failures. Collect optional human feedback separately from automated evaluation. Require all safety/ownership/compatibility gates, no material regression on protected metrics, and predeclared meaningful improvement; inconclusive means retain baseline. If no runnable evaluation access, generate a test plan and mark candidate unverified.

Produce report: baseline, candidate, evidence, metrics, regressions, limitations, recommendation (promote/reject/iterate), diff and rollback. Human approval is required to promote protected files, hooks, policies, plugin releases, or other changes beyond already authorized scope. Do not modify plugin instructions in place or claim self-updated unless a real authorized plugin update succeeds. For plugin changes prepare a versioned candidate, run evaluation and request maintainer approval; use available Plugin Creator only with explicit authorization and the exact plugin/release ID. If unavailable, provide patch and release instructions. After promotion verify active version and smoke checks; retain rollback candidate. Do not start recurring monitoring or another cycle without request.
