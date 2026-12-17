---
description: Draft a pull request from the actual comparison, without publishing it.
argument-hint: '[base revision, range or supplied patch]'
---

# Draft a pull request

Comparison: $@

Use a supplied patch as-is. For an explicit range, inspect the diff with that
range's semantics; do not substitute a merge-base diff for `A..B`. For a branch
comparison, confirm the base and head and use their merge-base diff. Inspect the
patch, not just commit subjects. Exclude unrelated local work and flag missing
evidence. If authorized, give `reviewer` the patch to identify release risks.
Draft a title, motivation, observable changes, compatibility and rollout notes,
and verification performed versus still needed. Do not run checks, commit,
push or open a PR.
