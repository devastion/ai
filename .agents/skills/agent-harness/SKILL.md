---
name: agent-harness
description: "Improve repository coding-agent instructions, skills, prompts, hooks and permission enforcement with verified runtime compatibility, explicit scope and regression checks."
---
# Harness the agent

Read [harness patterns](references/patterns.md). Inventory the actual runtime/version, existing instructions, tool permissions, hooks and skill discovery. Consult official installed docs/source or verified official documentation before emitting runtime-specific syntax. If unavailable, label pseudocode and offer a portable draft. Do not assume Pi, Pi-Bolt, Codex or Claude share an API.

Prioritize the smallest effective improvement: concise AGENTS.md instructions, scoped nested instructions only if supported, relevant context discovery, task acceptance criteria, reusable skills/prompts, then executable enforcement or hooks where needed. For each candidate explain observed failure, mechanism, exact paths, permissions, risks, test plan and rollback. Propose no more than a few high-value changes first. Show diffs, request explicit authorization for protected files and any hook installation/execution; use a separate maintenance scope. Preserve instructions and unrelated changes.

Behavioral rules are advisory. Enforce restrictions in an independent tool/OS sandbox where available, cover shell and delegated processes, path normalization, symlinks, moves, replacement and race risks. Git checks are detection, not prevention; hooks can be bypassed. Do not install hooks that silently execute external code or modify user configuration. Prefer existing infrastructure over new dependencies. Test on temporary fixtures, not protected real files. Report exact commands and observed results only; if tools are missing, provide commands for the human and label pending. Never authorize agents to rewrite their own policy or evaluators. Record before/after behavior for the retrospective.
