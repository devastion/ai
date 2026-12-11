---
name: spec
description: Write the requirements, edge cases, failure modes and acceptance criteria for an agreed design. Use before building a substantial feature or a high-risk change once its design is settled.
---

# spec

1. Restate the goal in one or two sentences and name who or what it serves. If the design is not settled yet, stop and
   say which decisions are open.
2. Draw the boundary: what is in scope, what is explicitly out, and which existing behaviour must not change.
3. Describe the interfaces the change adds or alters: commands, APIs, data shapes, files, configuration. Use the
   project's existing names and glossary terms.
4. List the edge cases and failure modes: empty and maximal inputs, invalid input at trust boundaries, concurrency,
   partial failure, missing permissions, upgrades from the current state. Give the intended behaviour for each.
5. Write acceptance criteria that a check can decide: each names an observable result ("`--dry-run` writes no file"),
   not an intention ("handles errors well").
6. List open questions separately instead of guessing. Ask the user about each.
7. Write it with [the spec template](templates/spec.md). Save it where the project keeps specs; without a
   convention, put it in the reply and ask where it should live.
