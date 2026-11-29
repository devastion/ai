# Evals

`evals.json` holds test prompts for this skill, in the `skill-creator` format
(`skill_name`, `evals[]` with `id`, `prompt`, `expected_output`, `files`, `assertions`).

Run them with the `skill-creator` workflow: one run with the skill, one baseline without it.
Grade each run against its `assertions`. Keep results outside the skill, in
`<project>/evals/harnessing-pi/` (one `iteration-N/` directory per run).

Add a case when the skill gets a new rule or fails in real use. Case 6 is a negative case:
the skill must pick the lightest option.
