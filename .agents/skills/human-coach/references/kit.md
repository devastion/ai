# Human coaching kit

## Reusable prompts (adapt exact paths)
- Context: "Inspect the relevant entrypoints and governing documents. Explain the current data flow, citing paths. Distinguish evidence from assumptions. No edits."
- Plan: "Propose two implementation approaches, including the smallest viable change. List trade-offs, failure modes, affected files and verification. Do not implement yet."
- Contract: "Turn this requirement into observable acceptance criteria and edge cases. Flag unresolved decisions before coding."
- Review: "Review this diff against architecture, security and acceptance criteria. Report findings with severity, path and evidence. Do not rewrite files."
- Reflection: "Which part of my task specification caused ambiguity or rework? Suggest a more precise prompt and explain the difference."
- Learning: "Teach me how this subsystem works through a concrete repository example and one safe exercise. Let me choose the next depth level."

## Exercise format
Skill / why it matters here / example / human action / agent action / expected output / verification / common mistake / optional teach-back.

## Next actions format
A. Smallest valuable improvement (effort, risk, learning, success check).
B. Deeper structural improvement (effort, prerequisites, learning, success check).
C. Practice/observe before changing (effort, learning, success check).
D. Custom or combine options.
State recommendation and rationale, then wait for selection if it changes scope.
