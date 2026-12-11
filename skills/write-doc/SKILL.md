---
name: write-doc
description: Draft a new README, guide, RFC or other technical document for human readers from notes, code or source material. Use when the user asks to write documentation that does not yet exist.
---

# write-doc

1. Name the reader and the one job the document does for them: evaluate a project, get it running, follow a
   procedure, approve a proposal. If either is unclear, ask.
2. Gather the facts from the source: code, commands, config, notes. Run the commands you document, or mark them as
   untested.
3. Start from the template for the job and drop sections the reader does not need:
   [README](templates/readme.md), [guide](templates/guide.md) or [RFC](templates/rfc.md). For another kind of
   document, follow the project's existing examples of it.
4. Lead with the answer: the first paragraph tells the reader whether they are in the right place and what they get.
5. Write in plain language with short paragraphs, concrete examples and runnable code blocks. Keep one fact in one
   place and link to it from elsewhere.
6. Check every command, path and link against the source, then list anything you could not verify.
