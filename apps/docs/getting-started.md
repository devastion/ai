# Getting started

This guide installs the workspace, runs its checks and previews these docs.
There is no build or link step for now: exporting resources to an agent
returns in a later project.

## Requirements

- Node.js 26.15.0 and pnpm 12.28.0 (pinned in `package.json`).
- The `agent` CLI on `PATH`, or `AGENT_BIN` set to it, only for live skill
  evaluations. See [Skill evaluations](./evals.md).

## Install and check

```sh
pnpm install
pnpm run typecheck
pnpm test
pnpm run lint:check
pnpm run knip
```

`lint:check` runs `pnpm ai check`, which validates every resource: names, entry points, frontmatter
and references between agents, prompts and skills.

## Change a resource

1. Edit `domains/<name>/`. Declare its `requires` in `domains/registry.ts`.
2. Run the checks above.
3. For a skill, run its evaluations with `pnpm run evals`.

## Preview these docs

Run VitePress from the docs workspace:

```sh
pnpm --filter @devastion/ai-docs run dev
pnpm --filter @devastion/ai-docs run build
```

The site is published to GitHub Pages from `main` (see [Repository › CI](./repository.md#ci)).

## Next

- [Repository](./repository.md): layout, scripts and checks.
- [Domains](./domains.md): resource registry and formats.
