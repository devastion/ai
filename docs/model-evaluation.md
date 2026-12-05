# Compare models manually

Use this procedure to compare models for your own workload. `/stats` reports observed usage; it does not measure correctness and is not a billing ledger. Do not start provider requests or paid evaluations without authorization. No automatic routing or evaluation runner is involved.

## Select a model

Choose a preset with `/preset anthropic` or `/preset openai`. `/preset status` shows the selected main model, its thinking level and the configured tier mappings. Use `/preset main strong`, `/preset main mid` or `/preset main cheap` to change only the main model for the current session. Subagent tier mappings and the saved preset default do not change. The existing thinking level is retained where supported. Reapplying a preset replaces the main selection; Pi records model changes in the session history. Use `/model` for other explicit selections.

## Compare like with like

1. Select representative, non-sensitive tasks and define the expected observable outcome before running them. Obtain authorization for any provider requests and spending.
2. Use a separate new session for each model and task. Start each from an equivalent workspace snapshot and provide the same prompt, context, tools, permissions and acceptance criteria. Record the model and thinking level from `/preset status` or `/model`.
3. Run each task independently. Record wall time, whether the acceptance criteria passed, human corrections, and any extra attempts or tool failures. Do not ask a model to judge its own output as a substitute for review.
4. Capture `/stats session` before leaving each session. Record observed input, output and cache tokens and reported cost by provider/model. Do not attribute a subagent's work to a physical model when the data does not establish it.
5. Compare quality first, then cost and elapsed time. Repeat enough cases to notice variability; a single run does not establish a performance or quality advantage. Preserve the same review rubric across models.

## Example task matrix

| Task | Acceptance criteria |
| --- | --- |
| Investigation | Identify the correct implementation and cite the relevant source paths. |
| Small implementation | Meet an explicitly stated behavior requirement and pass the focused regression test without unrelated edits. |
| Review | Identify seeded or independently verified defects with actionable evidence; avoid false positives. |

## Result template

| Task | Model / thinking | Pass / fail | Corrections | Elapsed | Input / output / cache tokens | Reported cost | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | |

Metrics remain local and use the extension's existing retention rules. They contain session identifiers and project basenames, which can be linkable; they do not contain prompt or reply text. Provider and cost coverage can be incomplete. Older usage records have no provider, and old zero cost values may mean either zero or missing: they cannot be distinguished retrospectively. `/stats` reports only usage observed by the extension, not necessarily every provider charge or subagent request. Treat reported costs as estimates and check the provider's billing records when accuracy matters.

To stop using this procedure, stop collecting comparison results; the existing metrics extension and its configured retention continue independently. To disable its collection, use the existing global metrics configuration (`enabled: false`).
