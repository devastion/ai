---
name: evidence
description: 'Record proof for a claim of success: the command, its exit code and the output tail, tied to a revision. Use whenever reporting that a check, criterion or fix passes.'
---

# Evidence

A success claim needs a recorded check in this turn:

- the exact command,
- its exit code (`0` for pass),
- the last lines of its output,
- the revision it ran against.

Without these, say "not verified" and name the command that would verify it.
Never mark a criterion passed from a file checkbox or from memory.
