---
name: glossary
description: Challenge and settle domain terms and keep GLOSSARY.md current. Use when discussing what a domain term means, naming a domain concept, or editing GLOSSARY.md.
---

# glossary

1. Read `GLOSSARY.md` (or `GLOSSARY-MAP.md`, which points to one glossary per context). Create it only when the first
   term is settled.
2. When a term conflicts with the glossary, raise it at once: "The glossary defines X as A, but you mean B. Which is
   it?"
3. When a term is vague or overloaded, propose one precise canonical term and name the alternatives to avoid.
4. Test the boundary of each term with a concrete edge-case scenario that forces a choice between neighbouring
   concepts.
5. When the user states how something works, check the code. Raise any contradiction.
6. Write each settled term into the glossary right away, in [the glossary format](references/format.md). Keep it free
   of implementation details: it defines language, not design.
