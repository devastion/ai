---
name: pi-skill
description: Creates, changes and debugs pi skills (`SKILL.md` with frontmatter, references, templates, scripts, evals). Use when asked to add, rewrite, split or fix a skill, to fix a skill that does not trigger or is not loaded, or to write its description or evals. To choose between skill, subagent, prompt template or extension, or for naming, use pi-code-style. For measured iteration on a skill, use skill-creator.
metadata:
  pi-version: "1.7.0"
---

# Pi skill

A skill is knowledge the model loads only when a task matches its description. Pi shows the model each skill's name, description and path; the body is read on demand.

Names, description style and the body checklist: `pi-code-style` (`references/naming.md`, `references/style-guide.md` §2). Read [references/skill.md](references/skill.md) for pi's locations, frontmatter constraints and trigger behaviour.

## Workflow

1. Copy `templates/skill.md` to `<skills dir>/<name>/SKILL.md`. Replace the tokens and delete the guidance comment.
2. Follow the writing rules in `references/skill.md`. Move bulk material into `references/` and mechanical steps into `scripts/`.
3. Delete the template's `## References` section if the skill has no `references/` files: the placeholder link does not exist.
4. Add `evals/evals.json` case data for the main workflows and at least one near-miss. Use [`/pi-eval-skill`](../../prompts/pi-eval-skill.md) to prepare or review manual routing checks.
5. Run `/reload` in a trusted root session and confirm `/skill:<name>` appears. When model runs are authorized, follow the [manual routing procedure](references/skill.md#manual-routing-checks); otherwise record that routing was not tested.

## In this repo

- Skills for the repo's users are generated: edit `agent/skills/<domain>/<name>/skill.ts` with `skillDoc`, register it in `agent/registry.ts`, run `pnpm run transpile`. See `pi-code-style` `references/generating.md`. Do not copy `templates/skill.md` for these.
- Skills for working on this repo are hand-written in `.pi/skills/<name>/SKILL.md`: this workflow applies.
- Skill scripts import only `node:*`, use `node:test`, and run as `node scripts/<name>.ts`.
- Run `pnpm run check`.

## Template tokens

| Token | Meaning | Format |
| --- | --- | --- |
| `__NAME__` | Skill name, same as the directory | kebab-case |
| `__DESCRIPTION__` | What the skill does | one sentence |
| `__TITLE__` | Heading | Title Case |
| `__TRIGGER__` | Phrases and situations that trigger it | plain text |
| `__SITUATION_*__`, `__STEP_*__`, `__CONSTRAINT__`, `__CONDITION__`, `__HOW_TO_CHECK_THE_RESULT__` | Body content | instructions |

`grep -rn "__[A-Z_]*__"` over the skill must return nothing when you finish.

## Done means

- Pi loads the skill with no startup warning.
- Matching and near-miss routing results are reported with evidence, or explicitly marked `not run`.
- No token, `TODO` or guidance comment is left.
