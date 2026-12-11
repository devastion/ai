---
name: plan
description: Break a spec or an agreed change into ordered implementation steps, each naming the check that proves it done. Use when the user asks for an implementation plan, and in plan mode.
---

# plan

1. Read the spec or the agreed change and the code it touches until you can name every file and interface involved.
   If a requirement is ambiguous, ask before planning around a guess.
2. Order the steps so each leaves the project working: interfaces before callers, migrations before code that needs
   them. Prefer a thin end-to-end slice first when the path is uncertain.
3. Make each step one reviewable unit: what changes, where, and the **check** that shows it worked (a command, a test,
   an observable result).
4. Add a final step that runs the project's full verification and inspects the diff.
5. Answer with the steps as a numbered list under a `Plan:` header, one step per item, so plan mode can turn them into
   todos:

   ```
   Plan:
   1. <change> in `<file>`. Check: <command or observable result>.
   2. ...
   ```

6. After the list, name the assumptions the plan rests on and the risks that would change it.
