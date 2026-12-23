# Repository

`@devastion/ai` is a private pnpm workspace. The repository combines domain resources, their validation, an evaluation CLI and engine, and documentation.

## Layout

| Path                  | Contents                                                       |
| --------------------- | -------------------------------------------------------------- |
| `apps/evals/`         | Evaluation CLI and interactive setup.                          |
| `apps/docs/`          | This VitePress site.                                           |
| `packages/shared/`    | Shared JSON helpers.                                           |
| `domains/`            | Domain resource bundles and dependency registry.               |
| `packages/resources/` | Resource discovery and validation.                             |
| `packages/evals/`     | Evaluation engine, fixtures and reports.                       |
| `scripts/`            | Repository lint script.                                        |
| `.pi/skills/`         | Skills for working on this repository. Not built or evaluated. |
| `.github/workflows/`  | Repository checks and documentation deployment.                |
| `package.json`        | Root scripts, tooling and Node/pnpm versions.                  |
| `pnpm-workspace.yaml` | Workspace members and dependency installation policy.          |

## Requirements

- Node.js 26.15.0 (`engines` in `package.json`).
- pnpm 12.28.0 (`packageManager`).
- The `agent` CLI, only for live skill evaluations (`AGENT_BIN` or `agent` on `PATH`).

`pnpm-workspace.yaml` sets `minimumReleaseAge`.

## Scripts

| Script                | Purpose                                            |
| --------------------- | -------------------------------------------------- |
| `pnpm run evals`      | Run the evaluation CLI in `apps/evals/`.           |
| `pnpm run test`       | Run Vitest tests.                                  |
| `pnpm run typecheck`  | Type-check the repository.                         |
| `pnpm run lint:check` | Run resource validation, Oxlint and format checks. |
| `pnpm run knip`       | Find unused code and dependencies.                 |

To run one test group or build the docs:

```sh
pnpm run test packages/evals
pnpm --filter @devastion/ai-docs run build
```

## Checks before a change lands

```sh
pnpm run typecheck
pnpm run test
pnpm run lint:check
```

Also run `pnpm run knip`.

## CI

On pull requests and pushes to `main`, `.github/workflows/test.yml` checks for tracked `dist/` or `node_modules/` files, installs from the frozen lockfile and runs type checking, resource and catalog validation, lint, formatting, Vitest and Knip. It fails if those steps leave unexpected source changes.

`.github/workflows/docs.yml` builds and deploys the site to GitHub Pages on relevant changes to `main` or manual dispatch.

## Configuration notes

- TypeScript is strict, ESM, bundler-resolved and `noEmit`; `.ts` import extensions are allowed.
- Vitest discovers `*.test.ts` under `apps/`, `domains/` and `packages/` without loading environment files.
- Formatting and linting are configured centrally at the repository root.
- Documentation CI builds `apps/docs/` and deploys `apps/docs/.vitepress/dist`.

## Generated and ignored paths

- `apps/docs/.vitepress/cache/` and `apps/docs/.vitepress/dist/` are generated.
- `node_modules/` directories contain installed dependencies, including in workspaces.
- Evaluation results are written under `apps/docs/evals/results/`.
- `.env` and `.env.*` are ignored, except `.env.example`.
