// oxlint-disable max-nested-calls -- the builder DSL nests by design
import { code, ol, p, section, table, ul } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

import { skillDoc } from '../../../config.ts';

export const bugFix: Doc = skillDoc({
  name: 'bug-fix',
  description:
    'Finds and fixes the root cause of a failure and proves the fix with a regression test or command. Use when the user asks to debug a failure, fix a problem, produce a minimal reproduction or fix failing checks. When the only evidence is a log file, use log-analysis first.',
  title: 'Bug fix',
  intro: [
    p(
      'Remove the cause of a failure, not its symptoms. Prove the result with a test or a command.',
    ),
  ],
  defaults: [
    ul([
      `Mode ${code('apply')} changes files as the focus needs. Mode ${code('read-only')} diagnoses and recommends the fix: never modify tracked files. Temporary files outside the repository are allowed in both modes.`,
      'Never commit or push.',
      `The prompt can name one focus from Pointers. Its procedure below picks the Workflow steps. With no focus, use focus ${code('debug')}.`,
      'If the target is missing and the focus has no default target, report that and stop.',
    ]),
  ],
  workflow: [
    ol([
      '**Scope.** Read the target and the code on the failing path. Include uncommitted work in every check.',
      `**Loop.** Follow phase 1 and 2 of the ${code('diagnosing-bugs')} skill: build a feedback loop that goes red on this failure, reproduce it and minimise it. Record the exact command and error text. When you cannot build a loop, report what you tried and stop.`,
      `**Cause.** Follow phase 3 and 4 of ${code('diagnosing-bugs')}: rank falsifiable hypotheses, then test one at a time with one probe per prediction. Ask why after each answer until the answer is a change you can make (Five Whys). Mark the root cause **confirmed** or **suspected**.`,
      `**Test (apply).** Write the regression test first and watch it fail for the stated reason. Use the ${code('tdd')} skill. Choose the seam that exercises the real failing path.`,
      '**Fix (apply).** Make the smallest correct change that makes the regression test pass. Run the loop again, then the regression test.',
      `**Clean up (apply).** Follow phase 6 of ${code('diagnosing-bugs')}: remove probes and temporary files.`,
      `**Report.** Fill ${code('templates/report.md')}.`,
    ]),
    section(
      'Focus procedures',
      ul([
        `**${code('debug')}**: all steps. In mode ${code('read-only')}, stop after step 3 and recommend the fix and its regression test.`,
        `**${code('fix')}**: steps 1, 3, 4, 5, 6 and 7. The cause may be known: confirm it before you edit. Make no unrelated change.`,
        `**${code('reproduce')}**: steps 1, 2 and 7. Write the prerequisites, inputs, expected result, actual result and the shortest reliable steps. Remove each variable that does not change the result. Never fix.`,
        `**${code('fix-checks')}**: run the project's checks. Fix each legitimate failure inside the current task with steps 3 to 7. Report unrelated failures separately.`,
      ]),
    ),
  ],
  validation: [
    p(
      'Report success only when the loop and the regression test pass after the fix, and the regression test failed before it. Report any other failing check separately.',
    ),
  ],
  gotchas: [
    ul([
      'Do not hide symptoms, weaken checks, disable rules, skip tests or suppress errors.',
      `When ${code('diagnosing-bugs')} says to ask the user and you cannot, report the question and stop that branch.`,
      `Support each claim with evidence: ${code('path:line')}, a command result or a concrete scenario.`,
    ]),
  ],
  pointers: [
    table(
      ['Focus', 'Mode', 'Default target', 'Reference'],
      [
        [code('debug'), 'apply, read-only', 'none', 'Focus procedures'],
        [code('fix'), 'apply', 'none', 'Focus procedures'],
        [code('reproduce'), 'read-only', 'none', 'Focus procedures'],
        [code('fix-checks'), 'apply', 'current task', 'Focus procedures'],
      ],
    ),
    ul([`${code('templates/report.md')}: report format.`]),
  ],
});
