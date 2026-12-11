---
name: write-skill
description: Create or edit instructions for agents, such as skills, prompt templates and AGENTS.md files. Use when the user asks to write, improve or prune one.
---

# write-skill

1. Pick the form:
   - **Skill**: a task the model should recognise on its own, or one that needs bundled scripts or references.
   - **Prompt template**: a `/name` message the user invokes; it carries its own prompt and takes arguments.
   - **AGENTS.md**: rules and facts that apply to every task in a project.

   Start a skill from [the skill template](templates/SKILL.md) and a prompt template from
   [the prompt template](templates/prompt.md).

2. Before adding one, check the existing skills and templates for an overlapping trigger. Extend or narrow the
   existing one instead of adding a rival.
3. Write the pointer (a skill's `description`, a template's `description`): what it does, then when it applies, with
   one trigger per distinct case. It is loaded every turn, so every word must change when the model reaches for it.
4. Write the body as numbered steps, each ending on a completion criterion the agent can check. Move material out of
   the body when only some runs need it, and point to it with the condition for reading it:
   - `scripts/`: deterministic steps the agent would otherwise improvise (scans, validation, state discovery).
   - `templates/`: forms the agent fills in to produce a document.
   - `references/`: rules, checklists and catalogues consulted on demand.
   - `assets/`: static files copied into the output as they are.
5. State the behaviour you want. Keep a prohibition only as a hard guardrail, paired with the positive target.
6. Prune: cut sentences the model already follows by default, facts it can look up in the repository, and anything
   said twice. To re-encode a long body densely, use the `compress` skill; keep the pointer in plain words.
7. Run `bash <this skill's directory>/scripts/validate.sh <skill directory or template file>...`. It checks the
   frontmatter (name, length, YAML quoting) and relative links. Fix every error, then confirm a realistic request
   would select the result over its neighbours.
8. If the repository keeps evals for its skills (an `evals/` folder beside other skills' `SKILL.md`, or a task that
   checks them), add cases in that format: realistic requests that should and should not select the skill, and a
   behaviour case with a deterministic check. Run the repository's check for them.
