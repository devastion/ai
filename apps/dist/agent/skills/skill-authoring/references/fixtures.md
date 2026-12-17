# Fixture design

Use `evals/evals.json` with `skill_name` and a nonempty `evals` list. Give each
case a stable integer `id`, a self-contained `prompt` and `expected_output`
that names observable criteria, including conclusions the evidence cannot support.
Both arms can read assets, so assets are task data, not grading guidance.

Use `evals/triggers.json` with distinct `query` strings and boolean
`should_trigger` labels. Include at least two of each label for a stratified
split. A negative case means the target should not be read, not that no other
skill is appropriate. Keep paraphrase families out of opposing splits when
constructing fixtures. Repeated attempts are not independent new scenarios.

A successful read measures selection. A paired grade measures quality. Neither
alone proves adoption is beneficial. Check the same competitors, model, fixture
fingerprint and repetition count before attributing a change to the description.

## Offline analysis in this repository

From the checkout use `pnpm run evals compare <baseline-id> <candidate-id>` or
`pnpm run evals matrix <run-id>`. Both are available in `pnpm run evals` too.
Saved runs live under `apps/docs/evals/results/`. Keep reports private because
they contain task and model text. These commands run without model credentials.

Compare matches exact cases and excludes pairs with either outcome missing.
Quality arms are separate; improvement runs compare the recommended descriptions
on held-out cases, not the best training scores. Resource figures cover all
recorded sessions including training. Legacy runs lack full fixture fingerprints.

Matrix rows separate expected (+) from unexpected (-) target reads. Columns
count distinct skills per completed attempt; None means no skill read. A row
can sum above its attempt count. The confusion table instead scores one strict
majority per query and excludes ties and unfinished observations from decisions.
