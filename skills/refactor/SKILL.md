---
name: refactor
description: Restructure code without changing its behaviour, including cleanup, simplification, code smells, renames and extractions. Use when the user asks to clean up, simplify, untangle or restructure code.
---

# refactor

1. Pin down the behaviour to preserve: public exports, outputs, side effects, error behaviour. Find the tests that
   cover it and run them; they must pass before you start. When coverage is thin, say what is unprotected.
2. Diagnose before transforming: name each smell and its cost, using [the smell catalogue](references/smells.md),
   and cite the evidence its smell page asks for.
3. Pick the smallest transformation that removes each cost, from the same catalogue, and follow its mechanics page.
   Prefer removing an abstraction to adding one.
4. Apply one transformation at a time and rerun the tests after each. When a rename crosses a public contract
   (exported API, config key, file path, CLI flag), list its consumers and ask before changing it.
5. Keep behaviour changes out. When you find a bug, report it instead of fixing it inside the refactor.
6. Finish with the full test suite and a diff read. Report each transformation, the smell it removed, and what the
   tests did not cover.
