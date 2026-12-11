---
description: Summarize this session so a new session can continue the work
argument-hint: '[focus]'
---

Write a handoff note for an agent that will continue this work in a new session and has seen none of this one. Use
these sections:

- **Goal**: what the user wants, and the decisions agreed so far.
- **Done**: what changed, with file paths, and what was verified and how.
- **Open**: unfinished steps, failing checks, unanswered questions.
- **Key files**: the files and commands the next session needs first.
- **Next step**: the single next action.

Report only what happened in this session; mark anything unverified. Change no files. Focus on ${@:-the whole session}.
End with one line: the new session can start from this note with `/pickup` followed by the note or a file holding it.
