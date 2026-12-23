---
name: verify-figures
description: Before sending a reply that states numbers, trace every figure back to a tool output, a file line or a calculation, and recompute every ratio, percentage and change. Use as a self-check on your own draft, not for auditing someone else's claims.
---

# Trace each figure in your draft

1. List every figure in the draft: counts, sizes, durations, versions used as
   quantities, percentages, ratios and ranges. Include figures written as
   words.
2. For each one, find its origin in this session: a tool result, a `path:line`
   read now, or a calculation from figures that themselves have an origin.
   A literal match is only a lead. Confirm the unit, scope, time window and
   meaning match the sentence. Reread a file that may have changed since you
   read it.
3. Recompute each derived figure from its inputs with a tool, for example
   `node -p '(412 - 380) / 380 * 100'`, rather than in your head. Share is
   part over whole; change is (new - old) / old. Keep percentage points apart
   from percent change, and state the rounding.
4. Fix the draft. A figure without an origin is removed, marked as an
   estimate, or sourced now. Every remaining figure has an origin you could
   cite on request.
