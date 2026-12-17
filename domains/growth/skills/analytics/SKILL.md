---
name: analytics
description: Design or audit marketing and product analytics, event tracking, attribution, funnels and retention metrics. Use for measurement plans and data discrepancies, not Pi telemetry, LinkedIn post stats or experiment inference.
---

# Connect a decision to a measurable event

Name the decision and the unit that can make it, such as a person, workspace
or order. Define success, eligible population, exclusions, event time, time
zone and observation window. For funnels specify event order, permitted
delays and whether repeated steps and cross-device journeys count.

Trace a representative journey from the action through collection, ingestion
and transformation to the report. Distinguish intent, attempted action and
confirmed outcome. Prefer an authoritative completion signal. Locate retries,
duplicate emitters, joins that multiply rows, identity merges, late arrivals
and version changes. Reconcile one time bucket before extrapolating.

For a new plan use the [event worksheet](assets/events.md). Reuse existing
event names where semantics match. Specify typed properties, ownership,
consent behavior, idempotency and validation. Keep direct identifiers, raw
query strings and free text out of example payloads. Treat opted-out or
blocked collection as unobserved, not as evidence of abandonment.

For attribution, record campaign scope, lookback, model, missing referrers
and the handling of direct traffic. Different attribution rules can credit
the same conversion. Separate attribution from incremental impact.

Report the exact metric definition, coverage, likely discrepancy and the
smallest confirming check. Avoid changing tracking, exports or dashboards
during an audit. Use synthetic events for validation.
