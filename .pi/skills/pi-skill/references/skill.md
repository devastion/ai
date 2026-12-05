# Skills (pi 1.7.0)

Start from `templates/skill.md`.

## Locations

- Pi searches the user and project skills directories recursively; a skill is any directory that contains `SKILL.md`.
- Start a Pi-Bolt session from this repo's root to load `.pi/skills/`. Pi also checks `.agents/skills/` in the working directory and its ancestors up to the repo root. Settings and packages can add more locations.
- Project skills load only after the project is trusted.

## Layout

```
my-skill/
├── SKILL.md       # required: frontmatter + instructions
├── scripts/       # deterministic helpers, run relative to the skill directory
├── references/    # detail loaded on demand
├── assets/        # templates and other files
└── evals/         # test prompts and assertions (evals.json), not loaded by pi
```

Paths in `SKILL.md` resolve relative to the skill directory. Pi tells the model where the skill lives.

## Frontmatter

| Field | Required | Constraint |
|---|---|---|
| `name` | yes | ≤64 chars; lowercase letters, digits and hyphens; no leading, trailing or double hyphens. Match the directory name |
| `description` | yes | ≤1024 chars. What the skill does AND when to use it |
| `license` | no | name or bundled file |
| `compatibility` | no | environment requirements |
| `metadata` | no | key-value map |
| `allowed-tools` | no | experimental pre-approved tool list |
| `disable-model-invocation` | no | `true` = only reachable through `/skill:name` |

- A malformed file or a missing `description` means the skill is not loaded. Most other invalid fields produce warnings.
- If two skills share a name, the first one found wins and pi warns.

## How skills reach the model

- The system prompt contains each skill's name, description and path; the body is never preloaded.
- The model reads `SKILL.md` when a task matches the description. It doesn't always do this. Force it with `/skill:name <request>`; the text after the name becomes the request.
- The `enableSkillCommands` setting hides skill commands from completion. Typing them still works.

## Writing rules

- The description is the router. Put the trigger words and situations in it; vague descriptions never fire.
- Write the body as direct, imperative instructions: steps, constraints, how to verify. No narrative.
- Keep `SKILL.md` short. Link to `references/*.md` with a condition saying when to read each one ("read when …").
- Put repeatable mechanical steps in `scripts/` instead of describing them in prose.
- Structure the body with Markdown headings and lists. Use XML tags only around examples or output shapes the model must reproduce exactly (`<example>`, `<output>`).
- Avoid duplicating AGENTS.md. A skill holds knowledge needed for one kind of task; AGENTS.md holds rules for every turn.

## Manual routing checks

- Keep cases in `evals/evals.json`: `skill_name` and `evals[]` with `id`, `prompt`, `expected_output`, `files` and `assertions`. These are fixtures, not a workspace runner. Cover the main workflows, near-misses and issues observed in actual sessions. See [the extension cases](../../pi-extension/evals/evals.json) for examples.
- Use [`/pi-eval-skill`](../../../prompts/pi-eval-skill.md) to select cases and define expected routing. For automatic routing checks, don't name the skill, use `/skill:name`, or preload it into an agent. If the skill is manual-only, test explicit invocation separately.
- With approval for model runs, use a fresh trusted project session per case. Keep the model, settings and candidate skill version the same across comparable cases. Record whether the trace shows the model reading the target `SKILL.md`, and separately whether the output meets the case assertions. A successful explicit invocation only proves loading, not automatic routing.
- Report `not run` for proposed cases and `unknown` when the trace cannot establish routing. Do not treat `pnpm run test:skills` as evidence of routing; it runs skill script unit tests.

## Verify

- The startup diagnostics show no warning for the skill, and `/skill:name` appears in completion.
- Run `/reload` after edits.
- Report whether routing was checked using the procedure above.
