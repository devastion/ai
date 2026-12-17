---
description: Review a concrete patch for regressions and missing safeguards.
argument-hint: '[staged, working tree, range or patch path]'
subagents: [reviewer]
inherit_context: false
---

# Review a patch

Scope: $@

Identify the exact diff, defaulting to uncommitted changes. Separate index,
working tree and untracked evidence. Trace affected callers, contracts and tests.
Review the scoped patch and paths. Request `security-reviewer` only for
relevant trust boundaries. Rank findings by impact with file, location, failing case and smallest
fix. State gaps if none found. Do not edit or execute checks.
