---
description: Explain how a repository, subsystem or feature fits together without changing it.
argument-hint: '[area or question]'
subagents: [explorer]
inherit_context: false
---

# Understand the system

Focus: $@

With no focus, orient me to the current repository. Start from project guidance,
entry points and public interfaces. Follow one representative operation through
its owners. Read only enough code to confirm the important relationships.

Explain the purpose, main components, data or control flow, important constraints
and where to start a change. Cite paths and symbols in reading order. Distinguish
documented decisions from inferred rationale. Use a small diagram only if it
clarifies the relationships. Do not edit files or run checks.
