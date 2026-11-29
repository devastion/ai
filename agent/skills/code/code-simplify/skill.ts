import { code, italic, ol, p, table, ul } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

import { skillDoc } from '../../../config.ts';

const ROWS: ReadonlyArray<readonly [string, string, string, string]> = [
  ['simplify', 'read-only, apply', 'current work', 'find.md'],
  ['speculative-code', 'read-only, apply', 'current work', 'find.md'],
  ['duplicates', 'read-only, apply', 'current work', 'find.md'],
  ['dead-code', 'read-only, apply', 'this project', 'find.md'],
  ['dependencies', 'read-only', 'this project', 'find.md'],
  ['inline', 'read-only, apply', 'none', 'restructure.md'],
  ['extract', 'read-only, apply', 'none', 'restructure.md'],
  ['comments', 'read-only, apply', 'none', 'restructure.md'],
];

export const codeSimplify: Doc = skillDoc({
  name: 'code-simplify',
  description:
    'Removes complexity the current requirements do not need, without changing behavior. Use when the user asks to simplify, dedupe, inline, find or remove dead code, find unused dependencies, tidy comments or find speculative code. For renames, behavior changes and general refactors, use code-edit; for measured performance optimization, use performance-profile.',
  title: 'Code simplify',
  intro: [
    p('Remove complexity that the current requirements do not need. Keep behavior unchanged.'),
  ],
  defaults: [
    ul([
      `Mode ${code('read-only')}: recommend changes. Mode ${code('apply')}, when the prompt names it, modifies files in the scope only. The focus does not change the mode.`,
      'Never commit or push.',
      `The prompt can name one focus from Pointers. Read its section of the reference before you start. With no focus, use the Workflow and focus ${code('simplify')}.`,
      'If the target is missing and the focus has no default target, report that and stop.',
    ]),
  ],
  workflow: [
    ol([
      '**Scope.** Read the target and the code it directly affects (callers, new units).',
      "**Baseline (apply).** Run the project's tests, lint and type check. Record the result. If a check fails before you start, report it and continue only on code the failure does not touch.",
      '**Find.** Apply the focus procedure. For each candidate, search for users: static references, dynamic loading, configuration, public exports and external entry points.',
      `**Fence.** Before you remove or merge anything, state why it exists (${italic("Chesterton's Fence")}). Keep it when the reason still holds.`,
      '**Change (apply).** Make the smallest change. Prefer deletion and existing primitives. Make one kind of change at a time.',
      '**Verify (apply).** Run the same checks as the baseline. Revert a change that breaks a check. Never weaken a check.',
      `**Report.** Fill ${code('templates/report.md')}.`,
    ]),
  ],
  validation: [
    p(
      `Each finding has search evidence and a stated reason it exists. In mode ${code('apply')}, every change passes the baseline checks.`,
    ),
  ],
  gotchas: [
    ul([
      'Prefer no change over a speculative change.',
      'Preserve public API, security controls and existing contracts.',
      'For conflicting evidence, keep the code and list it under Kept.',
    ]),
  ],
  pointers: [
    table(
      ['Focus', 'Mode', 'Default target', 'Reference'],
      ROWS.map(([focus, mode, target, ref]) => [
        code(focus),
        mode,
        target,
        code(`references/${ref}`),
      ]),
    ),
    ul([`${code('templates/report.md')}: report format.`]),
  ],
});
