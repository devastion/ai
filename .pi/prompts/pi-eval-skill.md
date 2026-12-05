---
description: Prepare or review manual checks for when a skill should load and when it should stay quiet
argument-hint: "<skill>"
---
<skill>$1</skill>

If <skill> is empty, ask me which skill and stop. Find it under `.pi/skills/` or `agent/skills/`. If it does not exist, say so and stop. Don't modify files or start model runs.

1. Read the skill description and its `evals/evals.json` if present. Follow the [manual routing procedure](../skills/pi-skill/references/skill.md#manual-routing-checks).
2. Select representative matching and near-miss cases. If coverage is missing, propose realistic requests that don't name the skill. For each, say whether it should load the skill and what counts as evidence.
3. If I supply session traces, compare expected and observed behavior. Otherwise show a case matrix and label every case `not run`. Ask me to run the cases in fresh sessions and share the observations.

Show me: expected and observed routing per case, and the next step. If observations justify a description change, propose a diff and wait for approval before applying it.
