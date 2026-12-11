# @devastion/resources

Ships the repo's **Bundled resources**: every **Skill** in `skills/` and every **Prompt template** in `prompts/` at the repo
root. Compiled into the agents that list `resources` in `apps/agents/agent.config.ts` (Pi 1.9.1).

- Entry: `src/index.ts`. `scripts/build-bin.ts` copies `skills/` and `prompts/` beside each agent's binary;
  on `resources_discover` the extension adds those two directories (under `getPackageDir()`) to Pi's own.
- Precedence: Pi appends these directories after the user's and the project's, so a skill or prompt template of the
  same name there replaces the bundled one (Pi reports the collision).
- A skill ships with its whole directory except `evals/`: `scripts/`, `templates/` and `references/` beside `SKILL.md`
  (`prompts/evals/` stays behind too). Skills run
  their scripts with `bash` from the user's repository, so the files need no executable bit.
- Checks: `vp run check:resources` validates the frontmatter and links; `scripts/verify-bin.ts` checks that every
  bundled skill and prompt template loads and that no template is shadowed by an extension command. Review rules for
  new skills and templates (one **Trigger** each, a negative trigger query for a near miss): `CODING_STANDARDS.md`.
- Options: none (`src/config.ts`, key `resources`).

<!--@include: ../.vitepress/options/resources.md-->
