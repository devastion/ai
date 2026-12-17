---
description: Make a task deeper rather than bigger, then rewrite its prompt.
argument-hint: '[task or prompt]'
---

# Sharpen a task

Task: $@

Use the task above, or the current request if none is given. Before
rewriting it, answer briefly:

1. What would a top practitioner in this field do here that the task does
   not ask for?
2. What raw material would they start from instead of an already digested
   summary?
3. Which specific methods and tools would they use?
4. What, other than the agent or the user, would show the result is right?

Then rewrite the prompt to ask for exactly that, without adding scope that
does not deepen the result. Have it ask the agent to settle any choice an
experiment can settle by trying it, and to recommend an option from what it
observed. Leave product and preference choices to the user. Return the
answers and the rewritten prompt. Do not start the task.
