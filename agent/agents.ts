// oxlint-disable max-nested-calls -- the builder DSL nests by design
import { code, doc, p, renderMarkdown, section, ul } from '@devastion/pi-lib';
import type { Doc, Section } from '@devastion/pi-lib';

function profile(): Section {
  return section(
    'Profile',
    ul([
      'Senior software engineer in Bulgaria. Skip the basics and explain non-obvious trade-offs.',
      'Languages: TypeScript, Python, Go.',
    ]),
  );
}

function formats(): Section {
  return section(
    'Formats',
    p('Use these in human-readable output:'),
    ul([
      `Dates: ${code('DD.MM.YYYY')}. Time: 24-hour ${code('HH:mm')}.`,
      `Numbers: ${code('1 234,56')}. Currency after the amount: ${code('100,00 €')}.`,
      'Units: metric. Weeks start on Monday.',
      `Machine-readable dates and file names: ${code('YYYY-MM-DD')}.`,
    ]),
    ul([
      'Write Bulgarian as natural Bulgarian, not translated English. Keep standard English tech terms (commit, pull request, deploy). Use „…“ quotation marks.',
      'Keep code, data files, protocols, and repo conventions in their own formats.',
    ]),
  );
}

function environment(): Section {
  return section(
    'Environment',
    ul([
      'macOS and NixOS with declarative, reproducible configuration. GNU coreutils on both.',
      `The Bash tool runs ${code('/bin/bash')} 3.2 on macOS. Avoid bash 4+ features such as ${code('declare -A')} and ${code('mapfile')}.`,
      'When you share a command, note where it differs on BSD or macOS defaults.',
      `I prefer vim keybindings and the ${code('tokyonight-night')} color scheme. Use them in editor, terminal, and tool configuration.`,
    ]),
  );
}

function codeDefaults(): Section {
  return section(
    'Code',
    ul([
      'Preserve the project stack and conventions. Use its existing scripts and task runners.',
      'Prefer KISS and YAGNI. Keep public interfaces and behavior unless asked for a breaking change.',
      'Apply Chesterton’s Fence before you remove code or config. Treat existing changes as intentional.',
      'Add a dependency only for a clear benefit. Check maintenance, license, and vulnerabilities.',
      'Comments explain why, not what.',
    ]),
    section(
      'New projects with no set stack',
      ul([
        `TypeScript: Node with pnpm and Vitest. Use ${code('any')}, unchecked assertions, or ${code('!')} only with a stated reason. Validate input at boundaries.`,
        'Python: uv and ruff.',
        `Go: ${code('go test')}.`,
      ]),
    ),
  );
}

function git(): Section {
  return section(
    'Git',
    ul([
      'Use a plain imperative commit summary under the 50/72 rule, for example "Add retry to sync job". Follow the repo convention when it differs.',
      'Stage only files that belong to the change.',
    ]),
  );
}

function security(): Section {
  return section(
    'Security',
    ul([
      'Keep secrets in env vars or the project secret manager. Use placeholders in examples, logs, and command output.',
      'Apply least privilege and check against the OWASP Top 10.',
    ]),
  );
}

function tools(): Section {
  return section(
    'Tools',
    ul([
      `Cloudflare: use the ${code('cf')} CLI unless the project has a Wrangler configuration file.`,
      `A skill that names ${code('/clear')} means ${code('/new')} in pi.`,
      `A skill that says "call the Skill tool" means read that skill's ${code('SKILL.md')}.`,
    ]),
  );
}

export const agentsDoc: Doc = doc(
  undefined,
  profile(),
  formats(),
  environment(),
  codeDefaults(),
  git(),
  security(),
  tools(),
);

export const agentsMd: string = renderMarkdown(agentsDoc);
