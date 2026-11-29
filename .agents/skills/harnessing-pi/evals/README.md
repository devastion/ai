# Evals

`evals.json` holds test prompts for this skill, in the `skill-creator` format
(`skill_name`, `evals[]` with `id`, `prompt`, `expected_output`, `files`, `assertions`).

Run them with the repo runner (see `evals/README.md`):
`pnpm run evals --root .agents/skills --include harnessing-pi`.
It runs each case with and without the skill and grades both against `assertions`.
Results go to `.skill-evals/iteration-N/` (git-ignored), outside the skill.

Add a case when the skill gets a new rule or fails in real use. Case 6 is a negative case:
the skill must pick the lightest option.
