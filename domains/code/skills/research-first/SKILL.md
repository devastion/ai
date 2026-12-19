---
name: research-first
description: 'Read the code, config and existing decisions before planning or editing. Use at the start of an issue plan or any change to unfamiliar code.'
---

# Research first

Before a plan or an edit:

1. Read the files the change touches and their direct callers. Cite `path:line`.
2. Search `docs/decisions/` and AGENTS.md for a convention that already answers the question.
3. Check the installed version of any library or CLI you rely on. Do not rely on memory.
4. Write what you observed separately from what you infer.

Research stays read-only. Put findings in the plan, not in chat.
