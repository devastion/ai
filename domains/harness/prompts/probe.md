---
description: Plan a controlled skill comparison or interpret existing evaluation reports offline.
argument-hint: '<skill and optional component, failure or report IDs>'
---

# Plan a skill experiment

$@

Apply `skill-authoring`. Identify the baseline, observable failure and
closest competing skill. Choose the component that could explain the
failure. Propose a small change, an alternative explanation and a case that
would distinguish them. Keep model, competitors, fixtures and budget fixed.

For routing, reserve held-out queries. For answer quality, compare matched
cases with and without instructions or reference access. Use supplied saved
reports to assess improvements, new failures, uncertainty, time and cost.
Never tune on the held-out answers. Suggest a combined patch only where the
evidence supports it and include a fresh check for interactions.

Return the plan and a concrete `/evals probe <skill> --component <choice>`
command using description, instructions or references. For saved runs,
use `/evals compare <baseline> <candidate>`. Do not start provider sessions
or modify files.
