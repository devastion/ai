# Context files and system prompt files

## How pi loads them

- `AGENTS.md` (or `CLAUDE.md`) loads from the global agent directory (`~/.pi/agent/`), every parent directory, and the working directory. Matching files are combined.
- `AGENTS.override.md` replaces `AGENTS.md` or `CLAUDE.md` in its own directory only.
- `SYSTEM.md` replaces pi's system prompt. `APPEND_SYSTEM.md` adds to it. A trusted project's `.pi/` file takes precedence over the global one, and the two are not combined.

Consequence: put rules that must always apply in `AGENTS.md`. Put defaults a project may replace in `APPEND_SYSTEM.md`.

## What to check

| Check | Recommend when it fails |
|---|---|
| A root `AGENTS.md` or `CLAUDE.md` exists | Create `AGENTS.md` with a Commands section (`/setup apply agents-md`) |
| It lists build, test, lint, and format commands | Add a Commands section (`agents-md`) |
| It stays short and points to docs instead of copying them | Move reference material into docs or a skill, and leave a pointer |
| Only `CLAUDE.md` exists | Keep it. A new `AGENTS.md` would take over in pi. Add the section to `CLAUDE.md` |
| A `.pi/SYSTEM.md` exists | Check that it is intentional: it removes pi's default prompt for this project |

## Scan signals without the `scan_project` tool

| Signal | Files |
|---|---|
| Language and package manager | `package.json` + lockfile, `pyproject.toml` + `uv.lock`/`poetry.lock`, `go.mod`, `Cargo.toml` |
| Formatter | `.prettierrc*`, `biome.json`, `[tool.ruff]` / `ruff.toml`, `[tool.black]`, Go (`gofmt`), Rust (`rustfmt`) |
| Linter, type checker | `eslint.config.*`, `.golangci.yml`, `tsconfig.json`, `mypy.ini`, `[tool.mypy]`, `pyrightconfig.json` |
| Tests | `vitest.config.*`, `jest.config.*`, `playwright.config.*`, `pytest.ini`, `conftest.py`, `*_test.go`, `.config/nextest.toml` |
| CI | `.github/workflows/*.yml`, `.gitlab-ci.yml`, `.circleci/config.yml` |
| Task runner | `justfile`, `Makefile`, `Taskfile.yml`, `package.json` scripts |
| Sensitive (names only) | `.env*`, `*.pem`, `*.key`, `credentials.*`, `.npmrc` |
| Pi setup | `.pi/` (`settings.json`, `extensions/`, `skills/`, `prompts/`, `SYSTEM.md`, `APPEND_SYSTEM.md`), `.agents/skills/`, `~/.pi/agent/` |

Skip `node_modules`, `.git`, `dist`, `build`, `target`, and virtual environments.

## Project settings

`.pi/settings.json` holds project-only defaults and loads after the user trusts the project. Propose it only for a concrete signal, for example extra skill or prompt paths, or a default model the team agrees on. Keep personal choices in the global file. Do not add a `packages` entry.
