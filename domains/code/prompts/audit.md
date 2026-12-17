---
description: Audit a bounded subsystem for correctness, security and operational risk.
argument-hint: '<subsystem and optional concern>'
subagents: [architect, security-reviewer, reviewer]
inherit_context: true
---

# Audit a subsystem

Boundary: $@

Establish assets, expected load and entry points. Trace normal operation, partial
failure, cancellation and recovery. Load `security-review` for trust boundaries.
Divide distinct concerns between `architect`, `security-reviewer` and
`reviewer`. Deduplicate by cause. Report reachable cases, evidence, impact
and smallest mitigation in priority order. No edits, probes or speculative issues.
