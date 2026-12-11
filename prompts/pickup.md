---
description: Continue work from a handoff note written by /handoff
argument-hint: '<note file | pasted note>'
---

Continue the work described in this handoff note (a file path or the note itself): ${@:-none given, so ask me to paste the note and stop}.

1. Read the note and the key files it names. Do not trust it yet: check each **Done** claim against the repository
   (`git status`, `git log`, the files, re-running a named check when it is cheap) and each **Open** item against the
   current state.
2. Report in a few lines: the goal, which claims hold, which do not (with the evidence), and anything the note leaves
   unclear. Ask about anything that changes the plan before acting on it.
3. When the claims hold and nothing is unclear, start on **Next step**.
