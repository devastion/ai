---
name: decide
description: Compare concrete options for a hard-to-reverse technical choice, recommend one, and record an ADR when warranted. Use when choosing between named alternatives such as libraries, architectures, data stores or migrations.
---

# decide

1. State the decision and the constraints it must meet: requirements, existing architecture, team, budget, deadlines.
   Read the code and docs that bound it.
2. List two to four real options, including "keep what we have" when it is viable. Drop options that fail a hard
   constraint, and say why.
3. Compare the survivors on the criteria that matter here: complexity, risk, effort, reversibility, operating cost,
   fit with the codebase. Back each claim with a source (official docs, local source, measurements) or label it as
   inference.
4. Recommend one option. Say what would make you change the recommendation.
5. Offer an ADR only when all three hold: the choice is hard to reverse, it would surprise a future reader, and it was
   a real trade-off. Write it with [the ADR template](templates/adr.md) once the user agrees.
