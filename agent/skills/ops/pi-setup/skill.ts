// oxlint-disable max-nested-calls -- the builder DSL nests by design
import { code, codeblock, link, p, section, table, ul } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

import { skillDoc } from '../../../config.ts';

const SIGNALS: ReadonlyArray<readonly string[]> = [
  [
    'Any project (pi has no permission prompts)',
    'Extension',
    'Confirm dangerous bash commands',
    code('guard-bash'),
  ],
  [
    'Lockfiles, `.env` files, or keys present',
    'Extension',
    'Block edits to protected files',
    code('protect-paths'),
  ],
  [
    'Formatter configured',
    'Extension',
    `Format after ${code('write')} and ${code('edit')}`,
    code('format-on-edit'),
  ],
  ['Linter or type checker configured', 'Extension', `Check on ${code('agent_end')}`, '—'],
  [
    `No ${code('AGENTS.md')}/${code('CLAUDE.md')}, or it lists no commands`,
    'Context file',
    'Commands section',
    code('agents-md'),
  ],
  [
    'Repeated multi-step workflow (release, migration, new component)',
    'Project skill',
    code('.pi/skills/<name>/SKILL.md'),
    '—',
  ],
  [
    `External service with a CLI (${code('gh')}, ${code('psql')}, ${code('aws')})`,
    'Project skill',
    'Skill that wraps the CLI',
    '—',
  ],
  [
    'Repeated prompt (review, changelog, commit message)',
    'Prompt template',
    code('.pi/prompts/<name>.md'),
    '—',
  ],
  [
    'Detected framework or tool with a known skill ecosystem',
    'Installable skill',
    `Search with ${code('find-skills')} (step 3)`,
    '—',
  ],
  [
    'Project-specific pi defaults (model, thinking, skills paths)',
    'Settings',
    code('.pi/settings.json'),
    '—',
  ],
];

const REPORT = `## Pi Setup Proposals

### Project profile
- Stack: <languages, frameworks>
- Tooling: <package manager, formatter, linter, tests, CI>
- Existing pi setup: <context files, extensions, skills, settings>

### Extensions
#### <name>
Why: <signal>
Where: \`.pi/extensions/<name>.ts\`
Apply: \`/setup apply <id>\` (or: ask pi to create it from the recipe)

### Context files
### Project skills
### Prompt templates
### Settings
### Installable skills
#### <owner/repo@skill>
Why: <signal>
Source: <install count>, <link>
Install: \`npx skills add <package>\` (read the source first)`;

export const piSetup: Doc = skillDoc({
  name: 'pi-setup',
  description:
    "Proposes improvements to a project's pi coding agent setup, covering skills found with find-skills, project-local extensions, context files such as AGENTS.md, project-local skills, prompt templates and settings. Use when asked how to set up or improve pi for a project, or to audit an existing pi setup. Never proposes third-party pi packages.",
  title: 'Pi Setup',
  intro: [
    p(
      `Analyze the project, then propose improvements. Propose only. Write a file only after the user approves that file. The templates in ${code('/setup apply <id>')} ask for confirmation themselves.`,
    ),
    p(
      `Never recommend or search third-party pi packages (${code('pi install npm:...')}). Cover only the categories below.`,
    ),
  ],
  sections: [
    section(
      'Steps',
      section(
        '1. Scan',
        p(
          `If the ${code('scan_project')} tool exists, call it on the project root. Otherwise gather the same facts with ${code('find')}, ${code('grep')}, and ${code('read')}, using the signals in ${link('references/context-files.md', 'references/context-files.md')}.`,
        ),
        p(
          `Read sensitive files (${code('.env*')}, keys, credentials) by name only. Never open them.`,
        ),
        p(
          'Done when you know: languages, package manager, formatters, linters, type checkers, test frameworks, CI, sensitive file names, context files, and the existing pi setup (project `.pi/` and the global agent directory).',
        ),
      ),
      section(
        '2. Match signals to proposals',
        p('For each category you propose, read its reference file first.'),
        table(['Signal', 'Category', 'Proposal', 'Apply id'], SIGNALS, { compact: true }),
        p('References:'),
        ul([
          `Extensions: ${link('references/extension-patterns.md', 'references/extension-patterns.md')}`,
          `Skills and prompt templates: ${link('references/skills-and-prompts.md', 'references/skills-and-prompts.md')}`,
          `Context files, system prompt files, settings: ${link('references/context-files.md', 'references/context-files.md')}`,
        ]),
        p('Rules:'),
        ul([
          'Tie every proposal to a signal from step 1.',
          'Skip anything the project or global setup already has.',
          'Give the top 1–2 per category and skip categories with no signal. If the user names a category, give 3–5 for that category only.',
          'Prefer a short project extension, skill, or prompt over anything installed from outside.',
        ]),
        p('Done when every category has 0–2 candidates, each with its signal.'),
      ),
      section(
        '3. Find installable skills',
        p(
          `Read the ${code('find-skills')} skill (${code('SKILL.md')} in the skills list). If it is not available, use the command directly. For each detected stack or tool, run:`,
        ),
        codeblock('npx skills find <term>', 'bash'),
        p(
          'Use terms from the scan, for example the framework or test runner. Report at most 3 skills per term, with source and install count.',
        ),
        p('Rules:'),
        ul([
          `Never run ${code('npx skills add')}. Give the command to the user.`,
          'Skills are third-party instructions and can contain scripts. Tell the user to read the skill source first.',
          'Without network access, skip this step and say so in the report.',
        ]),
        p(
          'Done when each installable skill has a source and install count, or the step is skipped with a reason.',
        ),
      ),
      section(
        '4. Report',
        p('Use this format. Omit empty sections.'),
        codeblock(REPORT, 'markdown'),
        p(
          `End with one line: the user can ask for more options in any category, or run ${code('/setup list')} to see the templates that fit this project.`,
        ),
        p('Done when each proposal has Why, Where or Install, and Apply.'),
      ),
    ),
  ],
});
