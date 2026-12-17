---
name: test-coverage-analysis
description: Audit existing tests and coverage reports against observable requirements. Use for untested behavior, weak assertions and misleading line or branch percentages, not choosing a release subset or designing a suite from scratch.
---

# Find behavior that could break unnoticed

1. List observable promises and their sources. Identify the revision, suite,
   instrumentation, exclusions and generated files behind any report. Missing
   mappings are unknown, not zero hits.
2. For each promise, locate the input, executed path and final assertion.
   Distinguish a line hit from a checked outcome. Follow helpers and mocks
   far enough to tell whether the assertion observes a real effect.
3. Imagine a wrong value, missing effect or duplicate transition. Which
   assertion fails? Flag self-derived expectations, unchecked async work,
   skipped tests and mocks that bypass the behavior they claim to cover.
4. Classify each promise as asserted, exercised only, not exercised or
   unknown. Give evidence locations and rank gaps by user impact. Avoid
   combining percentages with different denominators.
5. Suggest the smallest distinguishing observation per high-risk gap using
   `test-design`. Report proposed tests separately from verified results.
   Do not modify tests or execute mutations without a request.
