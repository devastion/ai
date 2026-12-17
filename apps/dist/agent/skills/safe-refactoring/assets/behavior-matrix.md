# Behavior comparison

Use one row per distinct caller and input, not per function. Remove irrelevant
rows. Record observed ordering and counts, not just final values.

| Caller and case               | Before: result or error | Effects and cleanup | After / evidence | Difference |
| ----------------------------- | ----------------------- | ------------------- | ---------------- | ---------- |
| Normal input                  |                         |                     |                  |            |
| Missing, empty or zero value  |                         |                     |                  |            |
| Invalid input                 |                         |                     |                  |            |
| Failure after partial work    |                         |                     |                  |            |
| Cancellation or repeated call |                         |                     |                  |            |

Keep intentional differences separate. Mark unexercised cases as inferred or
unknown rather than equal.
