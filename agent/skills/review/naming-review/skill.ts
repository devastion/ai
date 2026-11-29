import { code, ol, p, table, ul } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

import { skillDoc } from '../../../config.ts';

export const namingReview: Doc = skillDoc({
  name: 'naming-review',
  description:
    'Reviews and scores the names of files, directories, variables, functions and types, and reports weak names with evidence. Use when the user asks to review or score naming, find unclear or misleading names, check naming conventions, or audit file names. To apply one known rename, use code-edit.',
  title: 'Naming review',
  intro: [
    p(
      'Score names against a fixed rubric and report the weak ones with evidence. Read-only unless the prompt says apply.',
    ),
  ],
  defaults: [
    ul([
      `Target: the current changes, staged and unstaged. A path, range or project in the prompt replaces it. Focus ${code('score')} and ${code('files')} default to the whole project.`,
      `The prompt can name one focus from Pointers. Read its reference before you start. With no focus, use ${code('review')}.`,
      `Mode ${code('read-only')} never modifies files, commits or pushes. Mode ${code('apply')} renames only the findings the prompt or the user approves.`,
      'If the target is missing and the focus has no default target, report that and stop.',
    ]),
  ],
  workflow: [
    ol([
      `**Collect.** List the names in scope: from ${code('git diff HEAD')} for changes, or by reading the files. Read each file in full. Read the repo rules first (${code('AGENTS.md')}, ${code('CONTRIBUTING.md')}, lint config). They override the language defaults in ${code('references/conventions.md')}.`,
      `**Score.** Score each name 0 to 10 on the dimensions of ${code('references/rubric.md')}. Judge a name by what the code does, not by how it looks. Compute the weighted score per file and for the target.`,
      '**Select.** Keep names that score 6 or lower, or that break a repo rule. Group repeated problems into one finding. Report at most about 15 findings, worst first.',
      `**Apply (apply mode only).** Rename one finding at a time with the rename steps of the ${code('code-edit')} skill. Flag any public API, serialized name or file path before you change it. Run the project checks after the batch.`,
      `**Report.** Fill ${code('templates/report.md')}.`,
    ]),
  ],
  validation: [
    p(
      `Before you report, check that each finding has ${code('path:line')}, the dimension it fails, evidence from the code and a concrete suggested name. Check that the score table adds up to the weights.`,
    ),
  ],
  gotchas: [
    ul([
      'Skip rules that a linter or formatter already enforces (ruff N, clippy, golint, oxlint).',
      'Do not rename a public API, an exported symbol or a persisted name without flagging the break.',
      `A short name is fine in a small scope (${code('i')}, ${code('err')}, ${code('ctx')}). Judge length against scope.`,
      `The domain vocabulary of the repo wins over a generic synonym. Check ${code('GLOSSARY.md')} and existing usage first.`,
      'Report a score you computed from names you read. Do not guess names you did not open.',
    ]),
  ],
  pointers: [
    table(
      ['Focus', 'Mode', 'Default target', 'Reference'],
      [
        [code('review'), 'read-only, apply', 'current changes', code('references/rubric.md')],
        [code('score'), 'read-only', 'this project', code('references/rubric.md')],
        [code('files'), 'read-only, apply', 'this project', code('references/conventions.md')],
      ],
    ),
    ul([
      `${code('references/conventions.md')}: naming conventions per language, files and directories.`,
      `${code('templates/report.md')}: report format.`,
    ]),
  ],
});
