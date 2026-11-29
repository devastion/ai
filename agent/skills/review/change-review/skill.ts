// oxlint-disable max-nested-calls -- the builder DSL nests by design
import { code, ol, p, section, table, ul } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

import { skillDoc } from '../../../config.ts';

const ROWS: ReadonlyArray<readonly [string, string, string]> = [
  ['review', 'current changes', 'inspect.md'],
  ['regression', 'none', 'inspect.md'],
  ['race', 'none', 'inspect.md'],
  ['edge', 'none', 'inspect.md'],
  ['scope', 'current changes', 'summarize.md'],
  ['summary', 'current changes', 'summarize.md'],
];

export const changeReview: Doc = skillDoc({
  name: 'change-review',
  description:
    'Reviews a code change for defects and reports findings with evidence, read-only. Use when the user asks to review code or a diff, check for a regression or scope creep, summarize changes, or find races and edge cases.',
  title: 'Change review',
  intro: [
    p(
      'Find defects in a change and report them with evidence. Read-only: never modify files, commit or push.',
    ),
  ],
  defaults: [
    ul([
      'Target: the working tree, staged and unstaged, including relevant untracked files. An explicit branch base, range or diff replaces it.',
      'The prompt can name one focus from Pointers. Read its section of the reference before you start. With no focus, follow the Workflow and read no reference.',
      'If the target is missing and the focus has no default target, report that and stop.',
    ]),
  ],
  workflow: [
    ol([
      `**Prepare.** Get the change: ${code('git diff HEAD')} for the working tree, ${code('git diff <base>...HEAD')} for committed branch changes against a base, or the supplied range or diff. For a working-tree target, use ${code('git status --short --untracked-files=all')} to identify relevant untracked files and inspect them; report any not inspected. If the target is code and not a change, read it directly. Read each changed file in full, not only the hunks. For branch targets use HEAD versions of source, callers, tests and instructions (for example ${code('git show HEAD:<path>')}); discover callers in the HEAD tree, not the dirty checkout. For deleted files inspect the base or merge-base version and label it. Report any context you cannot inspect.`,
      '**Inspect.** Apply the focus procedure. Trace callers of each changed interface and check each against its preconditions, postconditions and invariants. Check that tests cover the changed behavior and that no test or check was weakened.',
      '**Classify.** Mark each finding **confirmed** (you traced it) or **risk** (you inferred it, with the check that would confirm it). Give it a severity: blocker, major or minor.',
      `**Report.** Fill ${code('templates/report.md')}, findings ordered by severity.`,
    ]),
    section(
      'Standards and Spec axes',
      p(
        `Focus ${code('review')} and ${code('scope')} use the two axes of the ${code('code-review')} skill, run one after the other in this context:`,
      ),
      ul([
        `**Standards**: the repo's documented rules (${code('AGENTS.md')}, ${code('CONTRIBUTING.md')}, lint config) plus the smell baseline in ${code('code-review')}. A documented rule wins over the baseline. A smell is always a judgement call.`,
        '**Spec**: the task, issue or spec that asked for the change. Quote the line for each finding.',
      ]),
      p(
        "Keep the findings of each axis apart. When no spec exists, skip that axis and list it under Open. Do not spawn sub-agents and do not ask for a fixed point: use this skill's target.",
      ),
    ),
  ],
  validation: [
    p(
      `Before you report, check that each finding has evidence (${code('path:line')}, a command result or a concrete scenario), is classified and is actionable.`,
    ),
  ],
  gotchas: [
    ul([
      'Do not report style preferences that tooling already enforces.',
      'Do not drop an axis silently.',
      `${code('git diff <base>...HEAD')} excludes uncommitted work; use a working-tree target when that is intended. ${code('git diff HEAD')} excludes untracked files.`,
    ]),
  ],
  pointers: [
    table(
      ['Focus', 'Mode', 'Default target', 'Reference'],
      ROWS.map(([focus, target, ref]) => [
        code(focus),
        'read-only',
        target,
        code(`references/${ref}`),
      ]),
    ),
    ul([`${code('templates/report.md')}: report format.`]),
  ],
});
