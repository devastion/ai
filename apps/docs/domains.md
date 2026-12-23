# Domains

A domain is a resource bundle under `domains/<name>/`. It can contain `skills/`, `prompts/` and `agents/`. `domains/registry.ts` defines domains and what each `requires`. Which domains a machine uses is chosen in `nix-systems`, not here.

## Current domains

| Domain    | Requires        |
| --------- | --------------- |
| career    | design, writing |
| code      | —               |
| debugging | code, testing   |
| design    | —               |
| git       | —               |
| growth    | —               |
| harness   | testing         |
| product   | —               |
| research  | code            |
| sessions  | —               |
| testing   | code, git       |
| writing   | —               |

Discovery rejects duplicate domain names, unknown required domains, dependency cycles and duplicate resource names of the same kind.

## Layout

```text
domains/<name>/
  skills/<name>/SKILL.md
  prompts/<name>.md
  agents/<name>.md
```

Skills are directories with a `SKILL.md` entry point. Prompts and agents are Markdown files with YAML frontmatter. Resource names are globally unique within each kind.

## Discovery and validation

`packages/resources/discovery.ts` scans `domains/`. It validates directory names, entry points, symlinks, duplicate names and declared dependencies. Validation also checks frontmatter references between agents, prompts and skills.

`pnpm ai check` runs these checks and lints each resource's frontmatter, reporting problems as `file:line: message`. `pnpm run lint:check` runs it before Oxlint and the format check.

## Add a domain

1. Create `domains/<name>/` with the resource kinds it needs.
2. Add the domain and its requirements to `domains/registry.ts`.
3. Run `pnpm ai check` and `pnpm test` to validate it.
