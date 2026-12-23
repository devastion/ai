# Domains

A domain is a resource bundle under `domains/<name>/`. It can contain `skills/`, `prompts/` and `agents/`. `domains/registry.ts` defines domains, dependencies and the `enabledDomains` list.

## Current domains

| Domain    | Enabled | Requires        |
| --------- | ------: | --------------- |
| career    |      no | design, writing |
| code      |     yes | —               |
| debugging |     yes | code, testing   |
| design    |     yes | —               |
| git       |     yes | —               |
| growth    |      no | —               |
| harness   |     yes | testing         |
| product   |     yes | —               |
| research  |     yes | code            |
| sessions  |     yes | —               |
| testing   |     yes | code, git       |
| writing   |     yes | —               |

An enabled domain cannot depend on a disabled domain. Discovery rejects unknown or duplicate enabled names, dependency cycles (even among disabled domains) and duplicate resource names of the same kind.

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

`pnpm run lint:check` runs these checks and lints each resource's frontmatter. There is no build or install step for now; it returns in a later project.

## Add a domain

1. Create `domains/<name>/` with the resource kinds it needs.
2. Add the domain and its requirements to `domains/registry.ts`; include it in `enabledDomains` there when appropriate.
3. Run `pnpm run lint:check` and `pnpm test` to validate it.
