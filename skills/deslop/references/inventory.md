# Inventory

Each kind below names what to list and the test an item must pass to stay. An item that fails its test is removed,
reverted or reported, as the kind says.

1. **New abstractions**: functions, types, classes, modules, interfaces, wrappers, config objects. Count call sites and
   implementations. Inline a helper with one caller and no domain meaning, remove a seam with one implementation,
   delete a wrapper that only forwards.
2. **New parameters, options, flags, config keys**: keep one only when some caller passes a value other than the
   default.
3. **Special cases**: branches keyed to one caller, value or hardcoded string, especially in shared code, and code that
   goes around an existing mechanism instead of through it. Report each with the change to the mechanism or the
   existing path that would remove it; do not fix it here.
4. **Duplicates**: logic that repeats a helper or path the codebase already has. Search before deciding. Switch to the
   existing one when the switch stays inside the change; otherwise report it.
5. **Guards**: try/catch, null checks, defaults, retries. Keep one only when you can name the caller, input or external
   system that produces the case, or it sits at a boundary where the repository handles failures (user input,
   network, files, external APIs).
6. **Extra output**: logs, metrics, comments, docstrings. Keep logs and metrics the task asked for or the repository
   requires there, and comments that state a non-obvious reason when the repository allows comments. Remove comments
   that narrate the code, the change or the task.
7. **Type escapes**: `any`, casts, non-null assertions, ignore pragmas added to silence errors. Fix the type when the
   fix is local; otherwise report it.
8. **Tests the change added**: list tests that mirror the implementation, assert only on mocks, or cover inputs that
   cannot occur, and ask the user before removing them. Tests that fail when the behaviour is reverted stay.
9. **Drive-by edits**: formatting, renames, reordering and refactors the task did not need. Revert them.
10. **Orphans**: imports, variables, functions, files and fixtures the change left unused. Delete them.
