import { checklist, code, p, section, ul } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

import { skillDoc } from '../../../config.ts';

export const unitTesting: Doc = skillDoc({
  name: 'unit-testing',
  description:
    'Plans or writes fast, deterministic unit tests for the logic of one function, class or module through its public interface. Use when the user asks for unit tests, table-driven or property-based tests, or when write-tests chose the unit boundary for a calculation, parser, validator, state transition or business rule. For behavior that depends on a real database, file system, network or framework wiring, use integration-testing; when the user names no layer, use write-tests.',
  title: 'Unit testing',
  intro: [
    p(
      "Prove a unit's behavior through its public interface, in milliseconds, with one case for each input class that changes the result.",
    ),
  ],
  sections: [
    section(
      'Defaults',
      ul([
        `Mode ${code('plan')} (the user asks to plan or list tests): read-only. Report the cases you would write, each with its source, and stop. Create, edit or delete no file.`,
        `Mode ${code('apply')} (default): write test files, fixtures and test helpers only. Never edit production code in a test-only request. A new test that fails because the code is wrong is a valid result: keep it and report the defect.`,
        'When the user asked for unit tests but a case can only be proven with a real collaborator, write what the unit boundary can prove and name the case and the tradeoff. Do not switch layers silently.',
        'Use real objects inside the unit. Replace only what is slow, nondeterministic or external: clock, randomness, network, process environment.',
        "Follow the repo's test framework, file layout and naming.",
      ]),
    ),
    section(
      'Checklist',
      checklist([
        [
          false,
          '1. Name the public interface and required behaviors or concrete risks. Read existing tests and omit behavior they already prove.',
        ],
        [
          false,
          '2. Choose representative inputs that prove the behavior. Add a boundary case only when a requirement or concrete risk justifies it.',
        ],
        [
          false,
          '3. Write each case as arrange, act, assert, with one behavior per test. Use a table or parametrized test when cases share a shape.',
        ],
        [
          false,
          '4. Assert on the returned value, raised error or observable state. Fix the clock and seeds. Share no mutable state.',
        ],
        [
          false,
          '5. Run the tests. Keep a test that fails because the code is wrong and report the defect. If a passing test might not be able to fail, check it once by inverting its expected value and restoring it.',
        ],
      ]),
    ),
    section(
      'Pitfalls',
      ul([
        'Excess cases slow product changes. Five values from the same input class, or one test per private helper, means five edits when the rule changes on purpose and no extra confidence.',
        'Mocking collaborators you own ties tests to the structure. A refactor that keeps behavior then breaks them.',
        'Computing the expected value with the same formula as the code proves nothing. Write literal expected values.',
        'Asserting on call order, private fields or a large snapshot fails on harmless changes.',
        "Do not test the language, the framework or a library's own behavior.",
      ]),
    ),
  ],
  validation: [
    p(
      'Done when each test runs without I/O, depends on no other test, names its behavior in plain words, maps to a listed behavior or risk, and passes or fails only because of a reported defect. In plan mode, done when the case list is reported and no file changed.',
    ),
  ],
  pointers: [
    ul([
      `Read ${code('references/techniques.md')} when you choose inputs, test doubles or the test shape. It holds techniques, dos and avoids, and examples.`,
      `${code('templates/unit-test.md')}: optional skeleton.`,
    ]),
  ],
});
