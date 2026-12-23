---
name: test-matrix
description: Generate pairwise (all-pairs) scenarios when several configuration factors, such as browser, role, locale or feature flag, multiply into too many combinations to test exhaustively. Use for choosing which combinations to run, not designing assertions for one behavior.
---

# Cover every pair, not every combination

1. List the factors and their values from the request, docs or config. Merge
   values that cannot change the outcome. Drop combinations the product
   forbids and note them as constraints.
2. Generate the rows with this skill's helper, from the working directory:

   ```sh
   node <skill directory>/scripts/pairwise.mjs browser=chrome,safari role=admin,guest dark=on,off
   ```

   Quote a factor whose values contain spaces. The helper prints a Markdown
   table in which every value of each factor meets every value of each other
   factor at least once. It exits 2 with usage on bad input.

3. Fix up the table. Replace a row that hits a constraint with the nearest
   allowed one, and check that its pairs still appear elsewhere. Add rows for
   known risky triples and for the most common real configuration; pairwise
   coverage alone misses faults that need three values together.
4. Return the table with its scenario count, the value pairs covered, the
   constraints applied and the rows you added. Label it a plan: nothing has
   been executed until each row reports a result.
