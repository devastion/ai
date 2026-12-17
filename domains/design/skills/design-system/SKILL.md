---
name: design-system
description: Extract or update an existing product’s design system in DESIGN.md. Document token ownership, themes and component conventions from evidence. Use ui-review for critique of a specific screen.
---

# Document the rules that govern this product

Choose one product and scope. Check its existing DESIGN.md, style guides,
token definitions, theme providers and shared component primitives. In a
monorepo, separate the common library from each application's overrides.
Preserve existing decisions unless newer authoritative evidence supersedes
them. Keep unresolved conflicts visible in the response.

Trace a semantic token through its alias, theme and component use. Record
the name authors should reference and any meaningful variations for dark
mode, density or viewport. Check representative surfaces before elevating
a convention. Avoid inferring a scale from one value or treating a local
exception as a general rule.

For screenshots or public sites alone, describe observable patterns and
limits. Do not invent token names, exact values, unseen states or brand
rationale. Keep private pages local.

Use the project's document structure and validator when available. Otherwise
use the [document outline](references/document.md). Write enough to guide
future implementation, including reuse boundaries and the few exceptions
that change decisions. Verify names resolve, theme differences remain intact
and examples use the actual shared components.

For a proposal return Markdown and a separate evidence summary. When asked
to save, change only the target DESIGN.md. Avoid rewriting product source,
installing tools or overwriting unrelated guidance.
