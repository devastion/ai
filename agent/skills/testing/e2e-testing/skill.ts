import { checklist, code, p, section, ul } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

import { skillDoc } from '../../../config.ts';

export const e2eTesting: Doc = skillDoc({
  name: 'e2e-testing',
  description:
    'Plans or writes a few end-to-end tests that drive the running system the way a user or client does (browser, CLI or public API) across real processes, configuration and auth. Use when the user asks for end-to-end, E2E, browser, UI, smoke or journey tests, or which cases deserve one, or when write-tests chose this boundary for a risk that shows only in the assembled system. For one contract with one dependency, use integration-testing; for logic, use unit-testing; when the user names no layer, use write-tests.',
  title: 'End-to-end testing',
  intro: [
    p(
      'Prove that the critical journeys work in the assembled system. Keep the count small and push every variation down to a cheaper boundary.',
    ),
  ],
  sections: [
    section(
      'Defaults',
      ul([
        `Mode ${code('plan')} (the user asks to plan or list tests): read-only. Report the cases you would write, each with its source, and stop. Create, edit or delete no file.`,
        `Mode ${code('apply')} (default): write test files, fixtures and test helpers only. Never edit production code in a test-only request. A new test that fails because the code is wrong is a valid result: keep it and report the defect.`,
        'When the user explicitly asks for a case at end-to-end level, write it there and state the cost: slower runs and more breakage on harmless changes. When the user asks which cases deserve end-to-end, keep only critical journeys and name the cheaper boundary for the rest.',
        "Use the repo's end-to-end tool. Add a browser driver or framework only with approval.",
        'Run against a local or dedicated test environment with seeded data. Never use production, shared user data or real credentials.',
      ]),
    ),
    section(
      'Checklist',
      checklist([
        [
          false,
          '1. Name the journey and the risk that only the assembled system shows: wiring, configuration, auth, routing, a cross-process regression.',
        ],
        [false, '2. Read the existing end-to-end tests. Extend a journey before you add one.'],
        [
          false,
          '3. Seed state through the fastest path (API, fixture, command). Drive only the steps under test through the UI or CLI.',
        ],
        [
          false,
          '4. In a UI, locate by role, label or test id. Wait for a condition, not a fixed time.',
        ],
        [
          false,
          '5. Assert the outcome the user sees, plus one stored effect when the journey promises it.',
        ],
        [
          false,
          '6. Run the tests. Keep a test that fails because the system is wrong and report the defect. Run a timing-dependent test again only to rule out flakiness. Check that no data is left behind.',
        ],
      ]),
    ),
    section(
      'Pitfalls',
      ul([
        'Excess cases slow product changes. Each end-to-end case is slow and crosses every layer, so one copy or layout change breaks many of them. Test one journey per critical flow; test validation rules and error variants at unit or integration level.',
        'Fixed sleeps, CSS or XPath selectors and order-dependent tests make the suite flaky.',
        'Retrying until green hides a real race. Find the cause or report it.',
        'Stubbing your own backend turns the test into a slow unit test. Stub only third-party services you cannot run.',
        'Keep journeys a named risk justifies even when they are costly: sign-in and access control, payment or data deletion, and flows with past regressions.',
      ]),
    ),
  ],
  validation: [
    p(
      'Done when each test runs against a non-production environment, cleans up its data, names a journey and its risk, passes or fails only because of a reported defect, and any variation tested here that a cheaper boundary could prove was requested and its cost stated. In plan mode, done when the journeys are reported and no file changed.',
    ),
  ],
  pointers: [
    ul([
      `Read ${code('references/techniques.md')} when you pick journeys, locators, waits or test data. It holds techniques, dos and avoids, and examples.`,
      `${code('templates/e2e-test.md')}: optional skeleton.`,
    ]),
  ],
});
