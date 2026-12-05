import { checklist, code, p, section, table, ul } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

import { skillDoc } from '../../../config.ts';

export const writeTests: Doc = skillDoc({
  name: 'write-tests',
  description:
    'Plans or writes the fewest tests that prove the stated behavior and the named risks, choosing the least costly boundary for each. Use when the user asks to add, write or plan tests, or improve coverage, for existing code, without naming a test layer or giving acceptance criteria. With acceptance criteria or a user story, use feature-testing; when the user names unit, integration or end-to-end tests, use that skill; to implement behavior together with its tests, use code-edit; to debug a failing test, use bug-fix.',
  title: 'Write tests',
  intro: [
    p(
      'Prove each requirement and each named risk once, at the least costly boundary that can observe it. Every extra case is code that has to change with the product.',
    ),
  ],
  sections: [
    section(
      'Defaults',
      ul([
        `Mode ${code('plan')} (the user asks to plan, list or propose tests): read-only. Run checklist steps 1 to 3 and report the plan. Create, edit or delete no file.`,
        `Mode ${code('apply')} (default): write test files, fixtures and test helpers only. Never edit production code in a test-only request. A new test that fails because the code is wrong is a valid result: keep it and report the defect.`,
        'Never commit or push. Add no test dependency or tool without approval.',
        'When the user names a layer, write the tests at that layer. If a cheaper boundary fits a case better, say so and give the tradeoff. Do not switch silently.',
        `Follow the repo's framework, layout, naming and helpers. Find them in ${code('AGENTS.md')}, the manifests and the existing tests.`,
        `Treat ${code('templates/')} as optional starting points. Delete every part you do not need.`,
      ]),
    ),
    section(
      'Choose the boundary',
      p(
        'Pick the cheapest row that can observe the behavior. Move one row down only when the cheaper boundary would need a test double for the very thing the risk lives in.',
      ),
      table(
        ['Boundary', 'Use when the behavior lives in', 'Skill'],
        [
          [
            'Unit',
            'Logic of one function, class or module: rules, parsing, calculations, state transitions',
            code('unit-testing'),
          ],
          [
            'Integration',
            'The contract with a real collaborator: database, file system, queue, HTTP API, framework wiring',
            code('integration-testing'),
          ],
          [
            'End-to-end',
            'The assembled, running system only: a critical user journey across processes, configuration and auth',
            code('e2e-testing'),
          ],
        ],
      ),
      p(
        `A feature is requirement scope, not a layer. When the task gives acceptance criteria or a story, use ${code('feature-testing')} to map each criterion to one of the rows above. Each specialist skill is a sibling directory of this one (${code('../<name>/SKILL.md')}).`,
      ),
    ),
    section(
      'Checklist',
      checklist([
        [
          false,
          `1. List the behaviors to prove, each with its source: a requirement line, an issue, a diff hunk, or ${code('path:line')} for a risk you can show (security, data loss, concurrency, a past regression).`,
        ],
        [
          false,
          '2. Read the existing tests. Drop behaviors they already prove. Extend an existing file before you create one.',
        ],
        [
          false,
          '3. Choose the boundary for each behavior from the table, or the layer the user named. In plan mode, report now and stop.',
        ],
        [
          false,
          '4. Read the specialist skill. Write the fewest cases that prove the uncovered behaviors and risks; add no case without a concrete reason.',
        ],
        [
          false,
          '5. Run the new tests. Keep a test that fails because the code is wrong and report the defect. If a passing test might not be able to fail, check it once, for example by inverting its expected value and restoring it.',
        ],
        [
          false,
          `6. Report the behaviors with their boundary and test, what is not covered and why, the defects found, and the commands with results. ${code('templates/test-plan.md')} fits this.`,
        ],
      ]),
    ),
    section(
      'Pitfalls',
      ul([
        'Excess cases slow product changes. Each test is code that must be read, run and rewritten when behavior changes on purpose. Do not add cases for imagined inputs, private helpers or behavior nobody asked for.',
        'Pushing every check to end-to-end makes the suite slow and flaky. Pushing every check to units with mocks misses the contract bugs. Use the table.',
        'Do not drop a test that a named risk justifies to keep the count low: authorization and injection checks, data loss on failure, concurrent writes and regressions stay.',
        'Coverage percentage is not a goal. An uncovered line with no requirement or risk behind it needs no test.',
        'Never weaken, skip or delete an existing test to get a pass, and never edit production code to turn a red test green in a test-only request.',
      ]),
    ),
  ],
  validation: [
    p(
      'Plan mode: done when each behavior has a source and a boundary and no file changed. Apply mode: done when each listed behavior maps to a test or to a "not covered" line with a reason, no new test lacks a listed behavior, and each new test either passes or fails only because of a reported defect.',
    ),
  ],
  pointers: [
    ul([
      `${code('templates/test-plan.md')}: optional plan and report table.`,
      `${code('unit-testing')}, ${code('integration-testing')}, ${code('feature-testing')}, ${code('e2e-testing')}: how to write tests at each boundary.`,
    ]),
  ],
});
