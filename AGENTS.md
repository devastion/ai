# AGENTS.md

Project rules for `~/Projects/ai`. Personal defaults live in the global
instructions, not here.

## Layout

- `domains/<name>`: skills, prompts and agents, enabled in
  `domains/registry.ts`.
- `apps/evals`, `packages/*`: the eval CLI and shared workspaces (`evals`,
  `resources`, `shared`). Evals run the `agent` CLI (`AGENT_BIN`); the agent
  and its extensions live in the `agent` repository.
- `dist/`, `apps/dist/`: generated output. Never edit them.

## Commands

- Install: `pnpm install` (lockfile: `pnpm-lock.yaml`).
- There is no build or link step; it returns in project 3.
- Checks before reporting success: `pnpm run typecheck`, `pnpm test`,
  `pnpm run lint:check`.
- Also run `pnpm run knip` after removing code or dependencies.

## Rules

- TypeScript: strict, ESM, `node:` imports, `.ts` import extensions,
  `import type` for types, no enums, namespaces or parameter properties.
- Skills: a folder with `SKILL.md` (frontmatter `name` and `description` only),
  `evals/evals.json` and `evals/triggers.json`. Quote descriptions that contain
  `: `.
- Gate results come from the agent's tool results. Do not record a check as passed
  from model text.
- Issue runs have no web or MCP tools. Keep fetched content out of them.
- Do not commit, push or change Git history unless asked.
