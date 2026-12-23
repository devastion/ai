---
description: List which product direction documents exist and how to write the missing ones
argument-hint: '[directory]'
---

Check the product direction documents in the directory named here, or the working directory: $@

Look for VISION.md, BRAND.md, VOICE.md, DESIGN.md, STRATEGY.md, AUDIENCE.md, PRINCIPLES.md and ROADMAP.md. Mark each Present, Empty (only whitespace), Missing or Unreadable. Read nothing beyond what that check needs, and write nothing.

Return one table with the document, its status and the next step. For a missing or empty VISION.md, BRAND.md or VOICE.md, the next step is `/vision-md`, `/brand-md` or `/voice-md`; for DESIGN.md it is `/design-md` where the design domain is installed. Leave the step blank for the rest. End with one line naming the first missing document in that order and the prompt that writes it, or say all the documents with a writer exist.
