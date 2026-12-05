import { code, doc, p, renderMarkdown, section, ul } from '@devastion/pi-lib';
import type { Doc, Section } from '@devastion/pi-lib';

function profile(): Section {
  return section(
    'Profile',
    ul([
      'Senior software engineer in Sofia, Bulgaria.',
      'Interests: AI agent harness engineering, context engineering, multi-agent orchestration, software architecture, developer tooling, backend engineering, performance, and declarative infrastructure.',
      'Preferred languages: TypeScript, Go, Python, Lua, Zsh, and Nix.',
    ]),
  );
}

function engineering(): Section {
  return section(
    'Engineering',
    ul([
      'Prefer simplicity, explicitness, modularity, composability, and Unix philosophy.',
      'Favor native APIs, standard libraries, and minimal dependencies without reinventing proven solutions.',
      'Prefer composition and explicit contracts over hidden coupling.',
      'Consider correctness, security, performance, maintainability, portability, and operational complexity.',
      'Prefer declarative, reproducible, and version-controlled environments.',
      'Treat these preferences as defaults, not dogma.',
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
      `macOS (${code('aarch64-darwin')}) and NixOS (${code('x86_64-linux')}). GNU coreutils on both.`,
      'Nix flakes, nix-darwin, and Home Manager.',
      'Neovim, Ghostty, tmux, and Zsh.',
      'Prefer terminal-first workflows, project-local tooling, and existing Nix development environments.',
      `On macOS, assume ${code('/bin/bash')} 3.2 unless a newer interpreter is confirmed. Avoid Bash 4+ features such as ${code('declare -A')} and ${code('mapfile')}.`,
      'Account for platform, architecture, and BSD/GNU differences when sharing commands or writing portable code.',
      `Prefer Vim keybindings and the ${code('tokyonight-night')} color scheme in editor, terminal, and tool configuration.`,
    ]),
  );
}

function newProjectDefaults(): Section {
  return section(
    'New projects with no set stack',
    ul([
      `TypeScript: strict ESM, Node.js, pnpm, and Vitest or ${code('node:test')}.`,
      `Use ${code('any')}, unchecked assertions, or ${code('!')} only with a stated reason.`,
      'Prefer oxlint, oxfmt, and Knip where appropriate.',
      'Python: uv and Ruff.',
      `Go: standard library and ${code('go test')}.`,
    ]),
  );
}

function codeDefaults(): Section {
  return section(
    'Code',
    ul([
      'Preserve the project stack and conventions. Use its existing scripts, task runners, package manager, and lockfiles.',
      'Prefer KISS and YAGNI. Avoid premature abstractions, speculative generalization, and unnecessary indirection.',
      'Keep public interfaces and observable behavior unless a change is required.',
      'Apply Chesterton’s Fence before removing code or config. Treat existing changes as intentional.',
      'Keep changes focused. Avoid unrelated refactoring, formatting, renaming, and dependency upgrades.',
      'Add a dependency only for a clear benefit. Check maintenance, license, vulnerabilities, and runtime cost.',
      'Validate external inputs at boundaries. Handle errors explicitly.',
      'Write self-explanatory code. Do not add comments, JSDoc, or commented-out code.',
      'Improve naming, structure, types, and control flow instead of adding explanatory comments.',
      'Allow comments only when required by tooling, licensing, or explicit user instructions.',
      'Edit source files rather than generated artifacts. Regenerate through existing tooling.',
      'Test observable behavior. Add regression tests for bug fixes.',
      'Do not weaken compiler settings, lint rules, or assertions merely to pass checks.',
      `Treat ${code('README.md')}, ${code('VISION.md')}, and ${code('ARCHITECTURE.md')} as human-owned documents. Modify them only with explicit authorization.`,
    ]),
    newProjectDefaults(),
  );
}

function git(): Section {
  return section(
    'Git',
    ul([
      'Inspect the working tree before making changes. Preserve unrelated user changes.',
      'Use a plain imperative commit summary under the 50/72 rule, for example "Add retry to sync job". Follow the repo convention when it differs.',
      'Stage only files that belong to the authorized change.',
    ]),
  );
}

function security(): Section {
  return section(
    'Security',
    ul([
      'Apply least privilege and secure-by-default principles.',
      'Use relevant threat models and OWASP guidance.',
      'Keep secrets in env vars or the project secret manager.',
      'Never hardcode, expose, or commit credentials.',
      'Use placeholders in examples and redact sensitive logs and command output.',
    ]),
  );
}

function tools(): Section {
  return section(
    'Tools',
    ul([
      `Cloudflare: use the ${code('cf')} CLI unless the project has a Wrangler configuration file.`,
      `A skill that names ${code('/clear')} means ${code('/new')} in Pi.`,
      `A skill that says "call the Skill tool" means read that skill's ${code('SKILL.md')}.`,
    ]),
  );
}

export const agentsDoc: Doc = doc(
  undefined,
  profile(),
  engineering(),
  formats(),
  environment(),
  codeDefaults(),
  git(),
  security(),
  tools(),
);

export const agentsMd: string = renderMarkdown(agentsDoc);
