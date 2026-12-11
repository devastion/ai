---
name: brainstorm
description: Turn a rough idea into an agreed design by questioning the user in rounds. Use when a feature, change or plan is not yet decided, or when the user asks to be grilled or to stress-test an idea.
---

# brainstorm

Map the idea as a **design tree**: every decision branches into the decisions that depend on it. The **frontier** is
every open decision whose prerequisites are settled.

1. Gather the facts yourself before asking anything: read the code, docs and glossary the idea touches. When the
   `subagent` tool is available, send a `scout` for codebase questions. Facts are your job; decisions are the user's.
2. Ask the whole frontier in one round. Number each question and give your recommended answer, worded so "yes"
   accepts it:

   ```
   ❓ **Q1** - **<title>**: <question, with the options when there are several>

   ➡️ <recommended answer>
   ```

3. Wait for the answers. Treat an unanswered question as still open, and say so in the next round.
4. Recompute the frontier: settled decisions unblock the ones that hung on them. A question that depends on another
   open question waits for a later round. When an answer contradicts the code or the glossary, raise the contradiction.
5. Repeat until the frontier is empty: every branch visited, every fact looked up, nothing silently assumed.
6. Summarise the agreed design as a list of decisions and ask the user to confirm it. Build nothing before they do.
