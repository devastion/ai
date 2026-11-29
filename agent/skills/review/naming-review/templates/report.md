# Naming review: <focus> (<mode>)

Target: <path, range or description>

Bottom line: <overall score out of 10 and one-line verdict>

## Scores

| Dimension | Weight | Score |
| --- | --- | --- |
| Accuracy | 30% | <0-10> |
| Intent and clarity | 20% | <0-10> |
| Consistency | 20% | <0-10> |
| Domain vocabulary | 10% | <0-10> |
| Scope fit | 10% | <0-10> |
| Searchability | 10% | <0-10> |
| **Total** | 100% | <weighted score> |

Per file, when the target has several: `path`: score.

## Findings

Worst first:

- **Name:** `<name>` at `path:line`
- **Fails:** <dimension, score>
- **Evidence:** <what the code does, and where the name disagrees>
- **Suggest:** `<new name>`
- **Risk:** <local | cross-file | public API | persisted>

## Kept

Names that look odd but are right, with the reason.

## Verification

Apply mode only: renames done, remaining references to old names, check results.

## Open

Skipped items and renames that need approval.
