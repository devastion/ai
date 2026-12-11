---
description: Compare what was delivered against each requirement in a spec or issue
argument-hint: '<spec or issue>'
---

Assess what was delivered against: $ARGUMENTS

List each requested behaviour and trace it from the public entry point into the code and the existing checks, citing
source and test assertions. Note internal wiring that exists but cannot be reached from the entry point. Classify each
requirement as verified by the evidence, implemented without an adequate check, missing, or too ambiguous to assess,
and keep what you ran apart from what you inferred from reading. Change no files.

Lead with the most consequential gap. For each open requirement, give the smallest implementation step or check that
would close it, and the decisions needed.
