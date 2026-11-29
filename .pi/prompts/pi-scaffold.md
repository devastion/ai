---
description: Scaffold a new extension, skill, agent or prompt template for this harness
argument-hint: "<kind: extension|skill|agent|prompt> <name> <purpose>"
---
<kind>$1</kind>
<name>$2</name>
<purpose>${@:3}</purpose>

If any of these is empty, ask me for the missing ones and stop. If <kind> is not extension, skill, agent or prompt, say so and stop.

Read the `pi-code-style` skill first, then the skill for <kind>: `pi-extension`, `pi-skill`, `pi-subagent` or `pi-prompt`.

1. Check <name> against `pi-code-style` `references/naming.md` and for collisions: existing directories and files, `registerCommand` names (`rg`), prompt names in `agent/prompts/` and `.pi/prompts/`, agent names, built-in tool names. On a violation or collision, show it and stop.
2. Propose the target path, the files to create and the frontmatter. For a skill, agent or prompt for this repo's users, the target is a generated `.ts` file registered in `agent/registry.ts`. For a skill that helps work on this repo, the target is `.pi/skills/<name>/SKILL.md`. An extension goes in `agent/extensions/<name>/`.
3. Ask "Create these files?" and stop until I answer.
4. On approval, create the files from the skill's `templates/` or from the generator pattern. Fill every token. Run `grep -rn "__[A-Z_]*__"` on the new paths, then `pnpm run fix` and `pnpm run check`. For a generated kind, run `pnpm run transpile` first.

Show me: files created, each check with its result, and the next step (`/pi-eval-skill <name>` for a skill).
