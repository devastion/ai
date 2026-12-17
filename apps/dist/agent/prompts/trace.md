---
description: Follow a specific input, event or state change to its observable result.
argument-hint: '[behavior or starting point]'
subagents: [explorer]
inherit_context: true
---

# Trace one path

Target: $@

Use the named target or the unambiguous current question. Otherwise ask which
input or event to trace. Inspect the actual implementation without edits or
execution. Follow one concrete case from entry to observable effect, including
registration, callbacks, transformations, state ownership and external handoffs.

Return the ordered path with file and symbol references and the value or state
at each important step. Show where a relevant error or alternate condition
changes the outcome. Mark inferred or unresolved links and the evidence needed
to confirm them. Do not present static inspection as an observed runtime trace.
