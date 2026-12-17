---
description: Answer a technical question using authoritative sources for the relevant version.
argument-hint: '<question and optional version or platform>'
subagents: [source-researcher]
inherit_context: false
---

# Research a technical question

Question: $@

Apply `technical-research`, loading it if not already present. If the question
is ambiguous, ask what decision to inform.
Consult `dependency-analysis` for package decisions if available. Keep private
project content out of external queries. Do not install, execute examples or
modify files.

Use `docs_fetch` when available, otherwise `web_search` and `web_fetch` for
public documentation. Use `github` for public repository or PR evidence.

Answer first, then cite the strongest evidence for the applicable version.
Resolve conflicts where possible, distinguish published guarantees from actual
implementation, and identify any uncertainty that could change the decision.
