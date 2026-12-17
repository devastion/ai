---
name: skill-authoring
description: Author or improve reusable agent skills, routing descriptions and evaluation fixtures. Use for SKILL.md workflows, missed triggers and held-out comparisons, not general prompts or ordinary application tests.
---

# Design a skill with a measurable boundary

1. Name the decision the procedure improves. Prefer a prompt for one explicit
   instruction and an extension for executable capabilities. Compare adjacent
   descriptions before adding a new skill.
2. Match the directory name to `name`. Write a single practical description
   with the positive intent and a useful exclusion. Keep `SKILL.md` actionable;
   link longer references, sample inputs and optional deterministic helpers.
3. Use the [fixture format](references/fixtures.md). Separate selection from
   answer quality, vary wording and include competing intents. Never expose
   rubrics, holdout prompts or answer keys as skill assets.
4. With permission, use `python3 scripts/balance.py < evals/triggers.json` to
   inspect label counts without printing prompts. It does not evaluate routing.
   For offline analysis use the [comparison worksheet](assets/comparison.md).
5. Calibrate against an observed failure. Compare the natural request, its
   closest decision boundary and an unrelated non-use case. Keep task, model,
   reasoning, tools, cwd and accessible files alike; vary only the candidate
   instruction. Check baseline prompt layers for accidental exposure, and
   judge the first response before follow-up coaching.
6. Review negative selections and inconclusive attempts separately. Tune only
   on training errors; require a complete comparison on unseen cases before
   recommending a replacement. Remove a line unless you can name the concrete
   failure its absence restores. When judging efficiency, include whole-task
   usage, retries and workers; prompt-token reduction alone is not task savings.
   Never launch paid runs, install a skill or apply a proposal without
   authorization.
