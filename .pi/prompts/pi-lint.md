---
description: Check the harness against the pi-code-style rules beyond what pnpm run check covers
argument-hint: "[kind: skills|prompts|agents|extensions|all]"
---
<kind>${1:-all}</kind>

Read the `pi-code-style` skill. Do not modify files until I approve.

1. Run `pnpm run check` and keep its failures.
2. Check only <kind>, or everything for `all`:
   - skills: names unique across domains; every `description` has what it does and `Use when …`; each `skill.ts` is registered in `agent/registry.ts`; hand-written skills in `.pi/skills/` have `name` equal to the directory.
   - prompts (`agent/prompts/` and `.pi/prompts/`): only `description` and `argument-hint`; every argument tagged; names unique across both locations, flat output; no clash with any `registerCommand` name; every file in `.pi/prompts/` starts with `pi-`.
   - agents: `snake_case` frontmatter keys; `name` equals the file name; full `provider/model-id` as in `agent/config.ts`; rule constants from `agent/config.ts`.
   - extensions: root `index.ts` only re-exports `src/index.ts`; tool names `snake_case`; events named `<ext>/<topic>/v<n>`; `tests/` and `README.md` exist; shared code imported as `@devastion/pi-lib`.
   - everywhere: `grep -rn "__[A-Z_]*__"` over `agent/` and `.agents/` finds nothing.

Show me: counts per kind, then findings (blocking, should-fix, nit), each with `path:line` and a concrete fix. Ask "Fix the blocking and should-fix findings?" and stop. On approval, fix only those, then rerun the checks that failed.
