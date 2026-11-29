# Restructure focuses

Two focuses share this file: `refactor`, `rename`. Use the section that matches the prompt.

## refactor

Improve readability, cohesion, type safety and separation of concerns. Behavior stays unchanged.

1. Run the verification commands first to set a baseline.
2. Pick named moves from the *Refactoring Catalog according to Fowler*. Apply one move at a time.
3. Preserve observable behavior and public contracts: signatures, return values, errors and side effects.
4. Before you remove or reshape code that looks pointless, find why it exists (*Chesterton's Fence*).
5. When a move breaks a check, revert that move. Record the prerequisite that the move needs. Do the prerequisite first (*Mikado Method*).
6. When the target is an incremental migration from an old unit to a new unit, run both side by side. Route callers over one at a time, then remove the old unit (*Strangler Fig*).
7. Run the verification commands again. Compare with the baseline: the same tests pass, and no assertion is weakened or removed.

Report behavior that no check covers as unverified.

Do not add speculative abstractions.

## rename

If the new name is missing, propose one and ask for approval. When you cannot ask, report the proposal as an open item and stop.

1. Apply the rename with the matching entry of the *Refactoring Catalog according to Fowler*, for example Rename Variable, Rename Field or Change Function Declaration.
2. Find every use of the old name: code, tests, documentation, configuration, generated files and string references.
3. Update references, tests and documentation consistently.
4. Identify the effects on external compatibility: public API, serialized names, file paths, environment variables, commands and persisted data.
5. When an external consumer exists, keep the old name as an alias or report the break.
6. Search for remaining references to the old name. List each one that you keep on purpose, with the reason.
7. Verify the changes with the project checks.
