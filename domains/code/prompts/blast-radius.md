---
description: Find what a change could break beyond its diff and prove the fact its safety depends on.
argument-hint: '[diff scope, branch or change]'
---

# Check the blast radius

Change: $@

Apply `change-impact`, loading it if not already present. Establish what the
change now does differently, including what the diff does not spell out.
Give `explorer` the scoped diff and ask it to trace affected consumers.
Run any authorized checks yourself.

Find the one fact the change is safe because of and spend the time there,
not on a long list of possibilities. Look where a symbol search stops: the
source and pinned version of libraries it calls, timing and teardown order,
serialized formats, stored data, flags and consumers several hops away.

Prove that fact as far as is cheap: cite the line, walk the failing case,
then run a small script or test against the real code from a temporary
location. Ask before running anything with effects outside it. Do not edit
tracked files.

Report what the change does; the safety fact with its proof level and the
output that proves it, or "unproven"; confirmed risks with `file:line`,
likelihood, cost and a check; risks checked and cleared; and the cheapest
test that would catch the real bug before merge.
