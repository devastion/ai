# Domains

A domain is a resource bundle under `domains/<name>/`. It can contain `skills/`, `prompts/`, `agents/`, `extensions/` and `lib/`. `domains/registry.ts` defines domains, dependencies and the `enabledDomains` list.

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
  extensions/<name>.ts
  lib/
```

Skills are directories with a `SKILL.md` entry point. Prompts and agents are Markdown files with YAML frontmatter. Extensions are TypeScript files or directories with an `index.ts` entry point. Resource names are globally unique within each kind.

## Discovery and installation

`packages/resources/discovery.ts` scans `domains/` and global extensions under `apps/pi/extensions/`. It validates directory names, entry points, symlinks, duplicate names and declared dependencies. Validation also checks frontmatter references between agents, prompts and skills.

`pnpm run build --resources-only` exports enabled resources and instructions to `dist/agent/`. `pnpm run link:pi -- --resources-only` links those outputs into the configured Pi profile. The root `scripts/link.ts` remains as a compatibility wrapper. Use `/reload`, then `/packages` to inspect checkout configuration and `/doctor` to check the running profile. The private Pi manifest exposes global extensions only; use build and link to install domains.

## Add a domain

1. Create `domains/<name>/` with the resource kinds it needs.
2. Add the domain and its requirements to `domains/registry.ts`; include it in `enabledDomains` there when appropriate.
3. Run `pnpm run build --resources-only` to validate and export it.
4. Review the build output, link when intended, then check `/packages` and `/doctor` in Pi.
