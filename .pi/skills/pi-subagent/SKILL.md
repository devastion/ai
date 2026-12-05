---
name: pi-subagent
description: Creates, changes and debugs pi subagents (`agents/*.md` with pi-subagents frontmatter) and their routing, tools, model and output format. Use when asked to add or fix a subagent, change its description, tools, model or frontmatter, or when `Agent` does not pick or spawn it. To choose between subagent, skill, prompt template or extension, or for naming, use pi-code-style.
metadata:
  package: "pi-subagents (this repo pins a fork: see piBolt.packages in agent/config.ts)"
---

# Pi subagent

A subagent is a delegated role the main agent spawns with `Agent`, in a fresh context that returns only a summary. Pi has no subagents itself: a package provides the `Agent` tool and the `/agents` command.

Read [references/subagent.md](references/subagent.md) for every frontmatter field, locations and settings. Style, naming and the standard body rules are in `pi-code-style` (`references/style-guide.md` §4).

## Workflow

1. Copy `templates/subagent.md` to `.pi/agents/<name>.md` (project) or `~/.pi/agent/agents/<name>.md` (global). Replace the tokens and delete the guidance comment.
2. Keep only the frontmatter fields you need. Look each one up in `references/subagent.md`. Fields are `snake_case`.
3. Give the fewest tools that work. Say in the body what the task message supplies and what to return.
4. Run `/reload`, check `/agents`, then spawn it once with `Agent`.

## In this repo

- Agents for the repo's users are generated: edit `agent/agents/<domain>/<name>.ts` with `agentDoc`, register it in `agent/registry.ts`, run `pnpm run transpile`. See `pi-code-style` `references/generating.md`. Do not copy the template for these.
- Agents for maintaining this repo are hand-written in `.pi/agents/<name>.md`. Do not register them. In replace mode, explicitly read the root `AGENTS.md` when the role needs it.
- Reuse the shared rule constants from `agent/config.ts` in generated agents. Pin a full `provider/model-id` from `agent/models.ts` for either kind.
- Run `pnpm run check`.

## Template tokens

| Token | Meaning | Format |
| --- | --- | --- |
| `__NAME__` | Agent name, same as the file | kebab-case |
| `__DESCRIPTION__`, `__TRIGGER__`, `__NOT_FOR__` | Routing line | plain text |
| `__MODEL__` | Model | `provider/modelId` or fuzzy name |
| `__ROLE__`, `__INSTRUCTION__`, `__INPUTS__`, `__CONSTRAINT__`, `__OUTPUT_SHAPE__` | Body content | plain text |

`grep -rn "__[A-Z_]*__"` over the agent file must return nothing when you finish.

## Done means

- `/agents` lists the agent with its tools and model, and without `(unavailable, fallback: inherit)`.
- A smoke run through `Agent` returns the output format the body defines.
- No startup warning such as `tools-error:`. No token or guidance comment is left.
