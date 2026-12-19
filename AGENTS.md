# AGENTS.md

Project rules for `~/Projects/ai`. Personal defaults live in the global
instructions, not here.

## Layout

- `apps/pi`: pi extensions, shared libraries and the build. Edit source here.
- `domains/<name>`: skills, prompts, agents and extensions, enabled in
  `domains/registry.ts`.
- `packages/*`: shared workspaces (`evals`, `resources`, `shared`, `telemetry`).
- `dist/`, `apps/dist/`, `~/.config/pi/agent`: generated or linked output.
  Never edit them. Change the source and rebuild.

## Commands

- Install: `pnpm install` (lockfile: `pnpm-lock.yaml`).
- After resource or instruction changes: `pnpm run build --resources-only`.
- Checks before reporting success: `pnpm run typecheck`, `pnpm test`,
  `pnpm run lint:check`.
- Link into the live pi config only when asked: `pnpm run link:pi`.

## Rules

- TypeScript: strict, ESM, `node:` imports, `.ts` import extensions,
  `import type` for types, no enums, namespaces or parameter properties.
- Skills: a folder with `SKILL.md` (frontmatter `name` and `description` only),
  `evals/evals.json` and `evals/triggers.json`. Quote descriptions that contain
  `: `.
- Gate results come from pi's tool results. Do not record a check as passed
  from model text.
- Issue runs have no web or MCP tools. Keep fetched content out of them.
- Do not commit, push or change Git history unless asked.
