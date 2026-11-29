---
name: pi-setup
description: Proposes improvements to a project's pi coding agent setup, covering skills found with find-skills, project-local extensions, context files such as AGENTS.md, project-local skills, prompt templates and settings. Use when asked how to set up or improve pi for a project, or to audit an existing pi setup. Never proposes third-party pi packages.
---

# Pi Setup

Analyze the project, then propose improvements. Propose only. Write a file only after the user approves that file. The templates in `/setup apply <id>` ask for confirmation themselves.

Never recommend or search third-party pi packages (`pi install npm:...`). Cover only the categories below.

## Steps

### 1. Scan

If the `scan_project` tool exists, call it on the project root. Otherwise gather the same facts with `find`, `grep`, and `read`, using the signals in [references/context-files.md](references/context-files.md).

Read sensitive files (`.env*`, keys, credentials) by name only. Never open them.

Done when you know: languages, package manager, formatters, linters, type checkers, test frameworks, CI, sensitive file names, context files, and the existing pi setup (project `.pi/` and the global agent directory).

### 2. Match signals to proposals

For each category you propose, read its reference file first.

| Signal | Category | Proposal | Apply id |
|---|---|---|---|
| Any project (pi has no permission prompts) | Extension | Confirm dangerous bash commands | `guard-bash` |
| Lockfiles, `.env` files, or keys present | Extension | Block edits to protected files | `protect-paths` |
| Formatter configured | Extension | Format after `write` and `edit` | `format-on-edit` |
| Linter or type checker configured | Extension | Check on `agent_end` | — |
| No `AGENTS.md`/`CLAUDE.md`, or it lists no commands | Context file | Commands section | `agents-md` |
| Repeated multi-step workflow (release, migration, new component) | Project skill | `.pi/skills/<name>/SKILL.md` | — |
| External service with a CLI (`gh`, `psql`, `aws`) | Project skill | Skill that wraps the CLI | — |
| Repeated prompt (review, changelog, commit message) | Prompt template | `.pi/prompts/<name>.md` | — |
| Detected framework or tool with a known skill ecosystem | Installable skill | Search with `find-skills` (step 3) | — |
| Project-specific pi defaults (model, thinking, skills paths) | Settings | `.pi/settings.json` | — |

References:

- Extensions: [references/extension-patterns.md](references/extension-patterns.md)
- Skills and prompt templates: [references/skills-and-prompts.md](references/skills-and-prompts.md)
- Context files, system prompt files, settings: [references/context-files.md](references/context-files.md)

Rules:

- Tie every proposal to a signal from step 1.
- Skip anything the project or global setup already has.
- Give the top 1–2 per category and skip categories with no signal. If the user names a category, give 3–5 for that category only.
- Prefer a short project extension, skill, or prompt over anything installed from outside.

Done when every category has 0–2 candidates, each with its signal.

### 3. Find installable skills

Read the `find-skills` skill (`SKILL.md` in the skills list). If it is not available, use the command directly. For each detected stack or tool, run:

```bash
npx skills find <term>
```

Use terms from the scan, for example the framework or test runner. Report at most 3 skills per term, with source and install count.

Rules:

- Never run `npx skills add`. Give the command to the user.
- Skills are third-party instructions and can contain scripts. Tell the user to read the skill source first.
- Without network access, skip this step and say so in the report.

Done when each installable skill has a source and install count, or the step is skipped with a reason.

### 4. Report

Use this format. Omit empty sections.

```markdown
## Pi Setup Proposals

### Project profile
- Stack: <languages, frameworks>
- Tooling: <package manager, formatter, linter, tests, CI>
- Existing pi setup: <context files, extensions, skills, settings>

### Extensions
#### <name>
Why: <signal>
Where: `.pi/extensions/<name>.ts`
Apply: `/setup apply <id>` (or: ask pi to create it from the recipe)

### Context files
### Project skills
### Prompt templates
### Settings
### Installable skills
#### <owner/repo@skill>
Why: <signal>
Source: <install count>, <link>
Install: `npx skills add <package>` (read the source first)
```

End with one line: the user can ask for more options in any category, or run `/setup list` to see the templates that fit this project.

Done when each proposal has Why, Where or Install, and Apply.
