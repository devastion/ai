---
description: Propose names for a symbol, file or concept
argument-hint: '<thing to name>'
---

Propose names for ${@:-the thing we are discussing}. Read the code where it lives or will live, the names its
neighbours use, and `GLOSSARY.md` or other domain docs when the project has them. Change no files.

Give three to five candidates, best first. For each: the name in the project's casing convention, one line on what it
says and what it could be mistaken for, and whether it matches a glossary term or an existing name. Prefer the domain's
word over a generic one (`Manager`, `Data`, `Helper`, `Util`), and flag a candidate that collides with an existing
name or glossary term with a different meaning.
