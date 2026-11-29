import { code, ol, p, table, ul } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

import { skillDoc } from '../../../config.ts';

export const docsWrite: Doc = skillDoc({
  name: 'docs-write',
  description:
    'Writes and updates documentation, minimal working examples and technical specifications that match the code. Use when the user asks to update docs, write a README or guide, create a minimal example or write a spec or requirements.',
  title: 'Docs write',
  intro: [p('Write documents that match the code. Check every fact against the source.')],
  defaults: [
    ul([
      `Mode ${code('apply')}: write only the files that the focus names. Never commit or push.`,
      `The prompt can name one focus from Pointers. Read its reference and ${code('references/style.md')} before you start. With no focus, use focus ${code('docs')}.`,
      'Page types (Diátaxis): give each page one type (tutorial, how-to guide, reference or explanation). Report pages that mix types as open items. Move content only when the project already separates page types.',
      'Requirements: write each in one EARS pattern (ubiquitous, event-driven, state-driven, optional feature, unwanted behavior).',
      'If the target is missing, report that the target is missing and stop.',
    ]),
  ],
  workflow: [
    ol([
      "**Scope.** Read the target and the code it directly affects (callers, new units). Read the project's existing documents for structure, tone and file location.",
      `**Read the source.** Check each command, path, flag, option and name against the code or the configuration. Use the project's own terms. Read ${code('GLOSSARY.md')} when it exists.`,
      `**Write.** Apply the focus procedure and ${code('references/style.md')}. Define each internal term at first use and show one concrete example for each abstract rule. Keep documents as plain text in the repository, next to the code that they describe.`,
      '**Verify.** Run each documented command that you can run. Compare the rest with the source. Check links the way you check code.',
      `**Review the diff.** If shell access is available, run ${code('git status --short')} and ${code('git diff HEAD')}; read each untracked file. Otherwise inspect changed files with available tools and report the diff as unverified. Remove unrelated edits that you made. Keep uncommitted changes that you did not make.`,
      '**Report.** State the changed files, the verified facts and what remains open.',
    ]),
  ],
  validation: [
    p(
      'Proceed to the report only when each documented command ran or is listed as unverified, and each fact matches the source.',
    ),
  ],
  gotchas: [
    ul([
      `Support each claim with evidence: ${code('path:line')} or a command result.`,
      `A project style guide wins over ${code('references/style.md')}.`,
    ]),
  ],
  pointers: [
    p(`Read ${code('references/style.md')} for every focus.`),
    table(
      ['Focus', 'Mode', 'Default target', 'Reference'],
      [
        [code('docs'), 'apply', 'none', code('references/docs.md')],
        [code('example'), 'apply', 'none', code('references/example.md')],
        [code('spec'), 'apply', 'none', code('references/spec.md')],
      ],
    ),
    ul([`${code('templates/spec.md')}: spec skeleton for focus ${code('spec')}.`]),
  ],
});
