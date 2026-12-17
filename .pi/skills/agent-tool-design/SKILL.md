---
name: agent-tool-design
description: Design or review a model-facing Pi tool, its schema, selection cues and error recovery. Use for agent calls, not slash commands or HTTP APIs.
---

# Design a tool the agent can call correctly

1. Start with a real task and the closest wrong tool. Explain when the agent should choose each. Check registered tools before adding another.
2. Write the smallest valid call and one invalid call. Make incompatible options mutually exclusive. Validate inputs before effects and state what repeating a call does.
3. Check project trust, permissions, cancellation and output bounds at the execution boundary. A confirmation in the description cannot enforce a permission.
4. Return enough evidence to choose the next action. Distinguish invalid arguments, refusal, interruption and partial completion. Never recommend a blind retry after an uncertain write.
5. Inspect the active declaration with `/doctor budget`. Compare the schema and guidance before and after the edit. Keep a constraint if removing it changes a consequential decision.
6. Verify selection, execution and recovery separately. Report which calls you checked and what remains unverified.
