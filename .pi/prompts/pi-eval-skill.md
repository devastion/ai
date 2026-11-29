---
description: Test whether a skill triggers on the right requests and stays quiet on near-misses
argument-hint: "<skill>"
---
<skill>$1</skill>

If <skill> is empty, ask me which skill and stop. Find it under `.pi/skills/` or `agent/skills/`. If it does not exist, say so and stop.

Do not modify the skill.

1. Read the skill's `description` and its `evals/evals.json` (if any).
2. If there is no `evals.json`, or it has no near-miss, write 5 requests that should trigger the skill and 5 near-misses that should not. Use realistic wording and never name the skill. Show them, ask "Run with these cases?" and stop until I answer. Skills in `agent/skills/` are generated: put new cases in `evals.json` next to the source.
3. Run `pnpm run evals --root <skills root> --include <skill>`. If it fails to start, show the error and stop.

Show me: a one-line result (N of M correct); a table of case, expected and actual; and, if any case failed, a proposed `description` as a diff with one line on why it fixes the misses. Ask "Apply this description?" and stop.
