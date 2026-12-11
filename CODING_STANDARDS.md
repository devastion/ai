# Coding standards

Judgement calls for review. The hard rules live in `AGENTS.md` and are enforced by `vp run check` (lint, types,
package boundaries, generated files, bundled resources); this file holds what no check can decide. Cite the rule's
heading in a finding.

## Scope

- Every changed line traces to the stated purpose. Reformatting, renames or "improvements" to adjacent code are
  findings; so is a feature, option or abstraction the purpose did not ask for.
- Code the change made unused (imports, helpers, options) is removed; pre-existing dead code is left alone and
  mentioned.

## Fit

- New code matches its neighbours: naming, error handling, file layout, comment style.
- Packages stay deep: a new export has a consumer that needs it; a wrapper that only forwards is inlined.
- An option that could weaken the safety gate or run commands outside it is tighten-only (`mergeProject`), even when
  the option's name does not say "safety".
- Error messages name the file, field or command at fault, as `resolve-config.ts` does.

## One home per fact

- A value, path or name that must stay consistent is defined once and imported; docs link to the page that owns a
  fact instead of restating it.
- Behaviour changes update their page in the same change: the extension's page in `apps/docs/extensions/`, the patch
  id's entry in `fork-patches.md`, the case table in `evals.md`, the Layout in `AGENTS.md` for a new top-level path.

## Tests and evals

- Tests assert behaviour through the public interface; a test that was edited to pass needs the reason in the diff.
- Eval checks are deterministic (workspace state, tool calls, exit codes); a check on the model's wording matches a
  pattern loose enough for any correct answer. What a check cannot decide goes in an assertion, which states one
  observable fact the judge can quote evidence for.

## Skills and prompt templates

- A new skill or template claims a trigger no existing one claims; a near miss with a neighbour becomes a negative query in the neighbour's `triggers.json`, and every skill carries its own `evals/`.
- A description says what the resource does, then when it applies; the body is steps with checkable completion
  criteria, with optional material behind a pointer in `references/`, `templates/` or `scripts/`.
- Comments and instructions explain constraints and reasons, not what the next line already says.
