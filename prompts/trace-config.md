---
description: Trace a setting to the code that uses it and explain which value wins
argument-hint: '<setting> [invocation or context]'
---

Trace how the effective value of this setting is resolved: $ARGUMENTS

Follow it from its declared default through every source the implementation reads (config files and how they are
found, environment variables, CLI flags, project or user overrides) to validation, normalisation, merging and the code
that finally uses it. Check how absent, empty, false and invalid values behave where they matter. Do not assume one
source always wins, and never print secret values. Change no files or settings.

Lead with the winning source for the given case and why the other inputs lose or never reach the consumer, citing
`path:line` for each step that affects the result. If the case is incomplete, give the precedence the code supports and
ask only for the context needed to name the winner. Say what you ran and what you inferred from reading.
