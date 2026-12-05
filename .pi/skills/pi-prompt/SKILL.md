---
name: pi-prompt
description: Creates and changes pi prompt templates (`/name` commands with `$1`, `$@` placeholders), context files (`AGENTS.md`) and system prompt overrides (`SYSTEM.md`, `APPEND_SYSTEM.md`). Use when asked to add a slash command that expands to instructions, fix placeholders or argument hints, add a rule for every turn, or change the system prompt. To choose between prompt template, skill, subagent or extension, or for naming, use pi-code-style.
metadata:
  pi-version: "1.7.0"
---

# Pi prompt

Covers three things: prompt templates the user starts with `/name`, context files loaded every turn, and system prompt overrides. A rule for every turn is one line in `AGENTS.md`, not an extension or a skill.

Read [references/prompt.md](references/prompt.md) for locations, placeholder syntax, expansion order and load order. Style rules for templates: `pi-code-style` (`references/style-guide.md` §3).

## Workflow: prompt template

1. Copy `templates/prompt.md` to `<prompts dir>/<name>.md`. Replace the tokens and delete the guidance comment.
2. Use `$1`, `$@` and `${1:-default}`, never `{{name}}`. Wrap user input in tags. State whether it may modify files.
3. Run `/reload`, then run `/<name>` with and without its optional arguments.

## In this repo

- Project maintenance prompts are hand-written at `.pi/prompts/pi-<name>.md` and load in a trusted root session. Do not register them.
- Shipped templates are generated: edit `agent/prompts/<domain>/<name>.ts` with `doc`, register it in `agent/registry.ts`, and follow `pi-code-style` (`references/generating.md`) to inspect fresh output. The output is flat (`dist/prompts/<name>.md`), so names are unique across domains.
- Escape pi placeholders in template literals: `\${1:-main}`.
- `AGENTS.md`, `APPEND_SYSTEM.md` and the settings files are generated too (`agent/agents.ts`, `agent/append-system.ts`). The repo's own `AGENTS.md` is hand-written.
- An extension command with the same name hides a template.

## Template tokens

| Token | Meaning |
| --- | --- |
| `__NAME__` | Command name (file name), kebab-case |
| `__DESCRIPTION__` | One line shown in completion |
| `__INSTRUCTION__`, `__OUTPUT_SHAPE__` | Body content |

`grep -rn "__[A-Z_]*__"` must return nothing when you finish.

## Done means

- `/name` completion shows the `description` and `argument-hint`.
- The template ran once with and once without optional arguments.
- No token or guidance comment is left.
