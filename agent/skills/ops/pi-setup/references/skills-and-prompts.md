# Skills and prompt templates

## Choose

| Need | Use |
|---|---|
| A repeated prompt, maybe with arguments, no extra files | Prompt template |
| A multi-step workflow that needs reference material, scripts, or templates | Skill |
| New executable behavior: a tool, a hook, a UI element | Extension (see extension-patterns.md) |

## Skills

Pi follows the Agent Skills specification.

- Location: `.pi/skills/<name>/SKILL.md` or `.agents/skills/<name>/SKILL.md` (project), `~/.pi/agent/skills/` or `~/.agents/skills/` (global).
- Frontmatter: `name` (lowercase letters, digits, hyphens, max 64 characters, same as the directory) and `description` (max 1024 characters). Optional: `disable-model-invocation`, `allowed-tools`, `license`, `compatibility`, `metadata`.
- Pi lists only name, description, and path at startup. It reads `SKILL.md` when a task matches, or when the user types `/skill:<name> [request]`.
- Supporting files go in `scripts/`, `references/`, `assets/` next to `SKILL.md`.

Set `disable-model-invocation: true` for skills with side effects (deploy, release, publish), so they run only through `/skill:<name>`.

### Skill candidates by signal

| Signal | Skill | Invocation |
|---|---|---|
| Migrations directory or ORM schema | `create-migration`, with the project's migration command and a validation step | Command only |
| Release tags, changelog file | `release`, with version bump and changelog steps | Command only |
| Component library | `new-component`, with a template from an existing component | Both |
| API routes, OpenAPI file | `api-doc`, with the spec location and update steps | Both |
| Service with a CLI (`gh`, `psql`, `aws`, `stripe`) | `<service>`, which documents the CLI commands the project uses | Both |
| Unusual conventions not covered by a linter | `project-conventions` | Model only |

Base each skill on what the project already does: read its scripts, existing files, and history. A skill made of generic advice adds context load without changing behavior.

## Prompt templates

- Location: `.pi/prompts/<name>.md` (project) or `~/.pi/agent/prompts/<name>.md` (global). The file name becomes `/<name>`.
- Frontmatter: `description`, optional `argument-hint` (`<required>`, `[optional]`).
- Arguments: `$1`, `$2`, `$@` or `$ARGUMENTS`, `${1:-default}`, `${@:N}`.

### Template candidates by signal

| Signal | Template |
|---|---|
| Pull request workflow | `/review [focus]`: review the current diff against the project's conventions |
| Changelog or release notes | `/changelog [since]`: draft entries from `git log` |
| Issue tracker references in commits | `/issue <id>`: start work on an issue with its context |
