---
name: pi-code-style
description: Naming rules and style guide for pi harness files in this repo — skills, subagents, prompt templates, extensions, tools, commands, events, packages, Nix names, plus how generated Markdown is built with the `@devastion/pi-lib` markdown builder. Use when naming or reviewing any pi resource, choosing between extension, skill, subagent, prompt template or AGENTS.md, writing frontmatter, or editing `agent/skills`, `agent/agents`, `agent/prompts` or `agent/registry.ts`.
---

# Pi code style

One source of truth for names and conventions across the `pi-extension`, `pi-skill`, `pi-subagent`, `pi-prompt`, `pi-package` and `pi-bolt` skills. Those skills say how to build; this one says how to name and write.

Precedence: the task > the repo `AGENTS.md` > this skill > habit. Rules marked **Repo override** in the references already reflect `AGENTS.md`.

## Choose the kind

| Need | Build | Skill |
| --- | --- | --- |
| Code that runs every time: tools, hooks, guards, UI, state | Extension | `pi-extension` |
| Knowledge the model loads only when relevant | Skill | `pi-skill` |
| Delegated role the model spawns with `Agent` | Subagent | `pi-subagent` |
| Workflow the user starts with `/name` | Prompt template | `pi-prompt` |
| Rule true for every turn, or a system prompt change | `AGENTS.md` / `APPEND_SYSTEM.md` | `pi-prompt` |
| External service with an MCP server | `mcp.json` entry or `pi.registerMcpServer()` | `pi-extension` |
| Bundle to version, share or install | Pi package | `pi-package` |
| Compile extensions into the pi-bolt binary | `pi-bolt compile` | `pi-bolt` |

Choose the lightest option that works. Do not write an extension when a skill, template or MCP entry is enough. Never copy content across kinds: a template names the agent, the agent preloads the skill, the skill holds the knowledge.

## Read next

- Naming a skill, tool, command, event, flag, package, Nix option, env var or branch: read [references/naming.md](references/naming.md).
- Writing or reviewing any file (writing rules, frontmatter, bodies, checklists, review order): read [references/style-guide.md](references/style-guide.md).
- Adding or changing a generated skill, agent or prompt (`.ts` source, `registry.ts`, `pnpm run transpile`, the markdown builder): read [references/generating.md](references/generating.md).

## Core rules

- Write direct, imperative instructions with a one-clause reason when a rule is not obvious. No capitalised `MUST`/`NEVER`, no filler such as "You are an expert".
- Follow the consumer's case for keys: skill and prompt frontmatter kebab-case, agent frontmatter snake_case, `settings.json` camelCase.
- Keep `:` out of every name. Pi uses it for `/skill:<name>` and duplicate commands.
- Use `grep -rn "__[A-Z_]*__"` to confirm no template token is left.
- Mark anything unconfirmed with **VERIFY** instead of guessing.

## Verify

- Names match the tables in `references/naming.md`.
- `pnpm run check` exits 0 after any change under `agent/`.
- After a change to generated resources, `pnpm run transpile` exits 0 and the output is in `dist/`.
