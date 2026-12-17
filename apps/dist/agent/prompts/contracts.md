---
description: Extract observable behavior and distinguish guarantees from accidents.
argument-hint: '<module, interface or path>'
---

# Extract behavior contracts

Target: $@

Trace callers and consumers. Use `api-design` to classify inputs, outputs, errors,
ordering, persistence, cancellation and side effects. Cross-reference docs,
tests and code. Return a behavior matrix with citations, contradictions and
unresolved assumptions. If authorized, ask `test-designer` for a counterexample
to the weakest guarantee. Do not edit or run checks.
