---
description: Plan the smallest complete change without editing the repository.
argument-hint: '<outcome and constraints>'
---

# Plan a change

Goal: $@

If the goal is missing, ask for it. Give `architect` a self-contained brief.
Inspect entry points, callers, existing facilities and project instructions.
For product-facing work, use the supplied product brief or inspect applicable
product-direction documents in the explicitly selected product directory. If
a brief is supplied, pass it or relevant source paths explicitly to child
agents rather than assuming they have the conversation. Missing documents do not
block planning; distinguish requirements from recommendations and surface
conflicts. Do not guess monorepo scope. Resolve only ambiguities that would
change the design. List ordered steps with
owning files, observable acceptance criteria and rollback boundaries. Separate
required work from optional follow-ups. Do not implement or run checks.
