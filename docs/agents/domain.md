# Domain Docs

This repo has one context: `GLOSSARY.md` and `docs/adr/` at the repo root.

## Before exploring

- Read `GLOSSARY.md`.
- Read the ADRs in `docs/adr/` that touch the area you are about to work in.

## Use the glossary's vocabulary

When your output names a domain concept (an issue title, a proposal, a hypothesis, a test name), use the term as
`GLOSSARY.md` defines it, and avoid the words it lists under _Avoid_. A concept the glossary lacks is either language the
project does not use (reconsider) or a gap: resolve it with the domain-modeling skill.

## Flag ADR conflicts

If your output contradicts an existing ADR, say so explicitly rather than silently overriding it:

> _Contradicts ADR-0002 (branding on the build output), but worth reopening because…_
