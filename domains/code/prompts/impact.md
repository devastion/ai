---
description: Map affected consumers, compatibility risks and required work before changing code.
argument-hint: '<proposed change or diff scope>'
subagents: [explorer]
inherit_context: true
---

# Assess change impact

Change: $@

Apply `change-impact`, loading it if not already present. Establish the baseline
and proposed behavior from the supplied change. For version changes, also consult
`dependency-analysis` if available.

Inspect without modifying files, installing packages or running checks. Return
a prioritized list of affected consumers with evidence, observable differences,
required actions and smallest verification steps. Call out migration order,
rollback limits and unresolved external users where relevant. Identify what
can remain untouched. Do not turn this assessment into an implementation.
