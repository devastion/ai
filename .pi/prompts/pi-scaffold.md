---
description: Scaffold a new extension, skill, agent or prompt template for this harness
argument-hint: "<kind: extension|skill|agent|prompt> <name> <purpose>"
---
<kind>$1</kind>
<name>$2</name>
<purpose>${@:3}</purpose>

If any of these is empty, ask me for the missing ones and stop. If <kind> is not extension, skill, agent or prompt, say so and stop.

Read the `pi-code-style` skill first, then the skill for <kind>: `pi-extension`, `pi-skill`, `pi-subagent` or `pi-prompt`.

1. Check naming and collisions across local and generated resources, extension commands and built-in tools. On a violation or collision, show it and stop.
2. Propose the target, files and frontmatter. A project maintenance resource uses the hand-written `.pi/skills/<name>/SKILL.md`, `.pi/agents/<name>.md` or `.pi/prompts/pi-<name>.md` path. A shipped resource uses the appropriate `agent/` generator and `agent/registry.ts`. If the audience is unclear, ask before choosing. Extensions for this harness go in `agent/extensions/<name>/`.
3. Ask "Create these files?" and stop until I answer.
4. On approval, follow the selected skill's template or generator workflow. Fill every token and check the new files for leftovers. File-creation approval does not authorize invoking the new prompt, agent or extension; report runtime smoke checks separately and ask first if they exceed the approved scope. Follow the root `AGENTS.md` verification rules; for generated resources, inspect the output in a fresh destination before using it.

Show me: files created, each check with its result, and the next step. For a skill, `/pi-eval-skill <name>` can prepare manual routing checks; it is not a scaffold gate.
