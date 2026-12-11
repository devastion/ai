# @devastion/resources

Ships the repo's **Bundled resources**: every **Skill** in `skills/`, every **Prompt template** in `prompts/` and every
theme in `themes/` at the repo root. Compiled into the agents that list `resources` in `apps/agents/agent.config.ts` (Pi 1.9.1).

- Entry: `src/index.ts`. `scripts/build-bin.ts` copies `skills/`, `prompts/` and `themes/` beside each agent's binary;
  on `resources_discover` the extension adds those three directories (under `getPackageDir()`) to Pi's own.
- Precedence: Pi appends these directories after the user's and the project's, so a skill, prompt template or theme of the
  same name there replaces the bundled one (Pi reports the collision).
- Options: none (`src/config.ts`, key `resources`).

<!--@include: ../.vitepress/options/resources.md-->
