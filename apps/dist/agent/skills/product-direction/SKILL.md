---
name: product-direction
description: Establish or refine product vision, brand identity, voice and decision principles from approved direction and first-party evidence. Use for product intent, not personal writing style, visual design systems or competitive acquisition research.
---

# Establish product direction

Use this procedure for VISION.md, BRAND.md, VOICE.md, STRATEGY.md, AUDIENCE.md and PRINCIPLES.md. Choose the specific product and audience; in a monorepo, use an explicitly selected product directory rather than guessing. Read existing guidance and relevant first-party evidence. Treat implementation as evidence of what exists, not what ought to exist. Reuse positioning research where available; do not redo competitive or acquisition research. Product voice is not an individual's personal writing style. DESIGN.md remains owned by the design-system skill.

Label statements as approved decisions, observed evidence, assumptions, proposed direction or unresolved questions. Preserve unrelated approved decisions. Ask focused questions only when a missing decision materially changes the document. Surface contradictions; do not silently resolve them. Do not invent customer evidence or aspiration. Existing documentation conventions and structure take precedence; otherwise consult the document-specific reference.

Return actionable Markdown with examples and consequences for future implementation. Show unresolved questions and conflicting evidence separately. Drafting is proposal-only: do not write unless explicitly asked. On an explicit write, touch only the requested document, preserve its unrelated decisions and reread it after writing or an uncertain/interrupted write.

## Product strategy extensions

Use STRATEGY.md for strategic bets, priorities and deliberate trade-offs; AUDIENCE.md for segments, jobs, needs and evidence; PRINCIPLES.md for durable cross-feature decision rules; ROADMAP.md for outcome-oriented priorities, never a task backlog. Add only when useful, and label confidence and evidence.

For `/product-init`, guide discovery across the three direction documents without requiring all decisions or documents to be completed. Ask one focused question at a time; permit useful partial drafts, but do not write without explicit permission. Reconcile contradictions before presenting proposed documents.

For `/product-review`, assess the supplied proposal or implementation against applicable approved direction. Cite the source documents, distinguish requirements from recommendations, identify conflicts with explicit non-goals, user-facing voice and brand boundaries, and missing evidence. Do not rewrite the product direction as a way to make the feature pass.
