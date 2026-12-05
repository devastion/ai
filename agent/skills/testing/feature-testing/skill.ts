import { checklist, code, p, section, ul } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

import { skillDoc } from '../../../config.ts';

export const featureTesting: Doc = skillDoc({
  name: 'feature-testing',
  description:
    'Plans or writes tests that prove each acceptance criterion of a feature, story, ticket or spec, at the least costly boundary per criterion, with a criterion-to-test map. Use when the user supplies acceptance criteria or a written requirement and asks to test it, check it is covered, or write acceptance or BDD tests. A feature test is requirement scope, not a layer: it can be a unit, integration or end-to-end test. For tests of code without stated criteria, use write-tests.',
  title: 'Feature testing',
  intro: [
    p(
      'Prove each acceptance criterion of a feature with a test, and nothing the feature does not ask for. The criterion sets the scope; the cheapest boundary that observes it sets the layer.',
    ),
  ],
  sections: [
    section(
      'Defaults',
      ul([
        'The requirement text is the source of truth: the issue, spec, story or user message. Do not invent criteria.',
        `Mode ${code('plan')} (the user asks to plan or map tests): read-only. Report the criterion-to-test map and the open questions, and stop. Create, edit or delete no file.`,
        `Mode ${code('apply')} (default): write test files, fixtures and test helpers only. Never edit production code in a test-only request. A new test that fails because the code is wrong is a valid result: keep it and report the defect.`,
        'When the user names a layer for the criteria, use it. If a cheaper boundary would prove a criterion better, say so and give the tradeoff. Do not switch silently.',
        "Use the repo's BDD tooling (Gherkin, Cucumber, pytest-bdd) only when the repo already uses it.",
      ]),
    ),
    section(
      'Checklist',
      checklist([
        [
          false,
          '1. Quote and number each acceptance criterion. List an ambiguous one (no threshold, no actor, no expected result) as a question instead of guessing.',
        ],
        [
          false,
          '2. Read existing tests and map criteria they already prove. For uncovered criteria, identify an observable outcome.',
        ],
        [
          false,
          `3. Choose the cheapest boundary that observes the outcome, then follow ${code('unit-testing')}, ${code('integration-testing')} or ${code('e2e-testing')} (sibling directories of this skill).`,
        ],
        [
          false,
          '4. Write the fewest tests that prove uncovered criteria, named in domain words. Add a case only for a required example or a concrete risk such as security, data loss, concurrency or a past regression.',
        ],
        [
          false,
          '5. Run the tests. Keep a test that fails because the code misses a criterion and report the defect.',
        ],
        [
          false,
          `6. Report the criterion-to-test map (${code('templates/feature-test-map.md')}), the open questions and the results.`,
        ],
      ]),
    ),
    section(
      'Pitfalls',
      ul([
        'Excess cases slow product changes. A test for each imagined scenario beyond the criteria freezes behavior nobody asked for, and every product tweak then has to rewrite it.',
        'Treating "feature test" as "end-to-end test" gives a slow, flaky suite. Most criteria are observable at a unit or integration boundary.',
        'Asserting on wording, layout or order that the criterion does not state breaks on harmless changes.',
        'Resolving an ambiguous criterion silently hides a product decision. Report it.',
        'A "must not" criterion, such as no account enumeration or no data shown to other users, is a security requirement. Test it.',
      ]),
    ),
  ],
  validation: [
    p(
      'Done when every criterion maps to a test or to an open question, every new test maps to a criterion or a named risk, and each test passes or fails only because of a reported defect. In plan mode, done when the map is reported and no file changed.',
    ),
  ],
  pointers: [
    ul([
      `Read ${code('references/techniques.md')} when you extract criteria, handle ambiguity or pick a boundary per criterion. It holds techniques, dos and avoids, and examples.`,
      `${code('templates/feature-test-map.md')}: optional criterion-to-test map.`,
    ]),
  ],
});
