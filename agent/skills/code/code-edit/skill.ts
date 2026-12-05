import { code, ol, p, table, ul } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

import { skillDoc } from '../../../config.ts';

const ROWS: ReadonlyArray<readonly [string, string, string]> = [
  ['implement', 'none', 'build.md'],
  ['test', 'none', 'build.md'],
  ['finish', 'current task', 'build.md'],
  ['todo', 'none', 'build.md'],
  ['types', 'none', 'harden.md'],
  ['errors', 'none', 'harden.md'],
  ['refactor', 'none', 'restructure.md'],
  ['rename', 'none', 'restructure.md'],
  ['conflicts', 'current merge conflicts', 'conflicts.md'],
];

export const codeEdit: Doc = skillDoc({
  name: 'code-edit',
  description:
    'Changes code in small, verified steps. Covers new behavior with its tests, type and error-handling improvements, refactors and renames. Use when the user asks to implement behavior, with or without tests, refactor, rename, resolve TODOs, resolve merge conflicts, or improve types or error handling. To only add or plan tests, use write-tests. For behavior-preserving complexity or dead-code removal, use code-simplify; for a measured performance bottleneck, use performance-profile. To plan or run a database migration, explicitly invoke /skill:database-migration.',
  title: 'Code edit',
  intro: [p('Change code in small steps. Prove each step with a check that you ran.')],
  defaults: [
    ul([
      `Mode ${code('apply')}: modify files in the scope only. Never commit or push.`,
      'The prompt can name one focus from Pointers. Read its section of the reference before you start. With no focus, use the Workflow only.',
      'If the target is missing and the focus has no default target, report that and stop.',
    ]),
  ],
  workflow: [
    ol([
      '**Scope.** Read the target and the code it directly affects (callers, new units). Read the local conventions: naming, typing, errors and test layout.',
      `**Baseline.** Find the test, lint and type check commands in ${code('AGENTS.md')}, the manifests or the task runner. Run them and record the result. If a check fails before you start, report it and continue only on code the failure does not touch.`,
      '**Change.** Apply the focus procedure. Make the smallest complete change. Reuse existing abstractions and dependencies. Write comments only for why, never for what. Test through real objects and assert on observable state. Use a test double only at a system boundary. Before you remove or change code, find why it exists.',
      '**Verify.** Run the same checks as the baseline, then compare.',
      `**Review the diff.** Run ${code('git status --short')} and ${code('git diff HEAD')}. Read each untracked file. Remove unrelated edits that you made. Keep uncommitted changes that you did not make.`,
      `**Report.** Fill ${code('templates/report.md')}.`,
    ]),
    p(
      `For a test-first cycle in focus ${code('implement')} or ${code('test')}, work red, green, refactor as the ${code('/tdd')} prompt does: a test that fails for the right reason, the smallest change that passes it, then cleanup. To choose which behaviors to test and the least costly boundary for each, use the ${code('write-tests')} skill. Choose the seams that exercise the real behavior and state them in the report.`,
    ),
  ],
  validation: [
    p(
      'Finish only when tests cover the change, every baseline check passes again and the diff holds no unrelated edits. Fix the code when a check fails. Never weaken, skip or delete a check or a test. When a change breaks a check, revert it, record the prerequisite and do the prerequisite first (Mikado Method).',
    ),
  ],
  gotchas: [
    ul([
      `Do not use the ${code('implement')} skill from here: it commits.`,
      `Support each claim with evidence: ${code('path:line')}, a command result or a concrete scenario.`,
      'A repo comment policy wins over the comment rule above.',
    ]),
  ],
  pointers: [
    table(
      ['Focus', 'Mode', 'Default target', 'Reference'],
      ROWS.map(([focus, target, ref]) => [code(focus), 'apply', target, code(`references/${ref}`)]),
    ),
    ul([`${code('templates/report.md')}: report format.`]),
  ],
});
