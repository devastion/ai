---
description: Isolate a failure and propose the smallest correction without editing files.
argument-hint: '[symptom, error or failing case]'
subagents: [investigator]
inherit_context: true
---

# Diagnose before fixing

Symptom: $@

Apply `root-cause-analysis`, loading it if not already present. Use the current
failure evidence when no symptom is supplied. If there is no identifiable
failure, ask for the expected and observed behavior.

Investigate only. Do not modify files or run unapproved reproductions. For a
resource regression, consult `performance-investigation` if available. Lead with
the cause and confidence, then give evidence, reproduction status, alternatives
ruled out, the smallest correction and the regression check. If unresolved,
name the single observation most likely to settle the diagnosis.
