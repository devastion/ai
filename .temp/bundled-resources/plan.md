# Plan

1. Write the 18 skills under `skills/`. Check: each has valid frontmatter, descriptions do not share triggers.
2. Write the 5 templates, delete `prompts/commit.md`. Check: no name in Pi's built-ins or extension commands.
3. Write the evals and fixtures. Check: `vp run check` type-checks and lints them.
4. Update `apps/docs/development/evals.md`. Check: table lists every new case.
5. Build and verify. Check: `run.sh` passes; the built agent's startup lists the skills and templates.
