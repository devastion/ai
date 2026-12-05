# Feature testing techniques

## Techniques

| Technique | Use when | How |
| --- | --- | --- |
| Specification by example | The requirement gives concrete examples | Turn each example into one test with the same values |
| Given, when, then | Any criterion | Given the starting state, when the actor acts, then the observable outcome. One outcome per test |
| Example mapping | A story has several rules | List rules, one example per rule, and questions. A rule without an example is a question |
| Boundary per criterion | Always | Ask where the outcome first becomes visible: a return value (unit), a stored or sent result (integration), a screen or CLI output across processes (end-to-end) |
| Traceability map | Always | One row per criterion: test name, boundary, result. Gaps show at a glance |
| Negative criterion | The requirement says "must not" or "only" | One test that tries the forbidden action and asserts it fails or reveals nothing |

## Do

- Quote the criterion in the test name or a short comment: `test_reset_link_expires_after_30_minutes`.
- Use the requirement's own values: if it says 30 minutes, test 30 minutes, not 29 or 31 as well, unless the edge is the risk.
- Reuse existing fixtures and builders from the specialist boundary.
- Keep a criterion that is already proven by an existing test in the map, pointing at that test.

## Avoid

- Inventing a number for a vague criterion such as "fast" or "user friendly". Ask for the threshold.
- One end-to-end test per criterion by default.
- Testing implementation steps the criterion does not mention.
- Adding scenarios "while you are there".

## Examples

Requirement:

> 1. A reset link expires 30 minutes after it is sent.
> 2. A reset link works once.
> 3. Requesting a reset for an unknown email shows the same message as for a known one.

Map:

| # | Criterion | Boundary | Test |
| --- | --- | --- | --- |
| 1 | Expires after 30 minutes | Unit (injected clock) | `test_link_is_rejected_30_minutes_after_sending` |
| 2 | Works once | Integration (token store) | `test_used_link_is_rejected` |
| 3 | Same message for unknown email | Unit (handler response) | `test_unknown_email_gets_the_known_email_message` |

Not written: a browser test per criterion, tests for email formatting, tests for tokens at 29 and 31 minutes.

Ambiguous requirement: "Export should be fast." Report: "Criterion 4 has no threshold. What duration, for what data size?" Write no timing test until answered.
