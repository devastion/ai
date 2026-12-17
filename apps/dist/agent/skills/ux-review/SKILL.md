---
name: ux-review
description: Review a product experience across task flows, usability, onboarding, trust and perceived value. Use to assess whether people can understand, choose and complete a goal; not for visual consistency alone or accessibility-only audits.
---

# Review the product experience

Start with the intended user, their goal and the product context. If these are
unclear, state the assumptions that materially affect the review. Trace the
experience from entry through completion, including onboarding and return use
when relevant. Look for unclear value, unnecessary decisions, hidden next
steps, unexpected consequences, weak feedback, dead ends and avoidable effort.

Inspect the evidence available: implementation, copy, existing product
conventions, analytics or user research if supplied, and rendered behavior if
accessible. Separate observed facts from hypotheses. Do not invent user
research, conversion impact or motivations. When evidence is incomplete,
identify the smallest observation or test that would resolve the uncertainty.

Consider usability principles in context: recognition over recall, clear
system status, user control, consistency, error prevention and recovery. Trace
failure and edge cases as well as the happy path. Treat onboarding as a way
to reach meaningful value, not a checklist; assess whether claims, permissions,
pricing or data use give users enough reason to trust the next step. Describe
perceived-value concerns as hypotheses unless supported by evidence.

Rank findings by how much they obstruct the goal, who is affected, frequency
when known, and confidence. For each, cite the affected step or screen, the
evidence, the user consequence, a minimal change and a way to validate it.
Avoid generic heuristic checklists, taste presented as fact, and broad
redesigns unsupported by the review. Use `ui-review` for visual hierarchy and
responsive consistency; use `accessibility-review` for a dedicated audit of
accessibility barriers. A review request alone calls for findings and proposed
changes, not implementation.
