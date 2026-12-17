---
name: unslop
description: Remove AI writing patterns such as filler, inflated vocabulary, forced triads and sycophancy from a draft, reply, commit message or post. Use for a plain-language editing pass, not structural critique or rewriting documentation for a reader.
---

# Cut the patterns, keep the meaning

1. Identify the genre, audience and voice. A project style guide, the
   author's own samples or `personal-voice` override the defaults in the
   [pattern catalog](references/patterns.md).
2. Before editing, list what must survive: claims, numbers, names, code,
   links, conditions, negations and the author's level of certainty.
3. Scan the catalog section by section and mark each hit with its number.
4. Rewrite only the hits. Replace a vague claim with the mechanism, number or
   source the text supports. If it supports none, delete the sentence rather
   than invent one. Do not swap one stock phrase for another.
5. Reread the result as the reader. Check that each sentence says something
   specific to this subject and that nothing from step 2 changed. When the
   original and revision are both saved as project files, suggest
   `/prose compare <original> <revision>` to the user.

Return the edited text. When asked to review instead, list hits by number
with location and the smallest replacement. Leave quoted material, code, logs,
error messages and legal text unchanged.
