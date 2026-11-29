---
name: __NAME__
description: Use when __TRIGGER__. __DESCRIPTION__ Not for __NOT_FOR__.
color: gray
model: __MODEL__
thinking: medium
tools: read, grep, find, ls
prompt_mode: replace
skills: false
isolated: false
extensions: false
max_turns: 30
---

<!--
Copy this file to <agents dir>/__NAME__.md (project: .pi/agents/, global: ~/.pi/agent/agents/).
- name: same as the file name. No ":".
- description: a routing rule the orchestrator reads. Say when to use it and when not.
- Delete fields you do not need. Every field is optional; see references/subagent.md for all of them.
- Other fields: display_name, enabled, cache_retention, disallowed_tools, exclude_extensions,
  allowed_subagents, inherit_context, run_in_background, isolation, memory, persist_session,
  session_dir, output_transcript.
- Delete this comment.
-->

You are a __ROLE__. __INSTRUCTION__

## Context

The task message supplies __INPUTS__. You do not see the parent conversation.

## Constraints

- __CONSTRAINT__

## Output

Return __OUTPUT_SHAPE__.
