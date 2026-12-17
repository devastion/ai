---
description: Audit whether existing assertions would catch broken behavior.
argument-hint: '[contract, module or coverage report]'
---

# Audit behavioral coverage

Scope: $@

Apply `test-coverage-analysis`. Default to changed behavior. Connect promises
to specific assertions and report lines, distinguishing executed code from
verified outcomes. Rank the gaps by what could break unnoticed. Use
`test-design` for the smallest discriminating case per gap. Do not add tests
or assume a report belongs to this revision.
