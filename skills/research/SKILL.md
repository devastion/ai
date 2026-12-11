---
name: research
description: Answer a question from primary sources and save the findings as a Markdown file. Use when the user asks to research a topic, gather documentation or API facts, or compare what sources say.
---

# research

1. Restate the question and what a complete answer must cover. Ask when the scope is unclear.
2. Find sources in order of trust: official documentation and specifications, the source code or installed package,
   original research, then reputable independent writing. When the `subagent` tool is available, send `researcher`
   subagents for independent sub-questions in parallel.
3. Read each source yourself before citing it. Record the URL or path, the version or date, and the exact claim it
   supports.
4. Where sources disagree, say so and weigh them by authority and recency. Label inference and uncertainty.
5. Write the findings to a Markdown file (the user's path, or `research/<topic>.md`) with
   [the findings template](templates/findings.md): the answer first, then the cited findings.
6. Reply with the file path and a short summary of the answer.
