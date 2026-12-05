import { checklist, code, p, section, ul } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

import { skillDoc } from '../../../config.ts';

export const integrationTesting: Doc = skillDoc({
  name: 'integration-testing',
  description:
    'Plans or writes integration tests that run your code against real collaborators (database, file system, queue, HTTP API, framework routing or configuration) and prove the contract between them. Use when the user asks for integration, repository, database, API or contract tests, or when write-tests chose this boundary for a query, migration, transaction, serialization, file write or wiring that a unit test with doubles cannot prove. For pure logic, use unit-testing; for a whole user journey, use e2e-testing; when the user names no layer, use write-tests.',
  title: 'Integration testing',
  intro: [
    p(
      'Prove the contract between your code and one real collaborator. Leave the logic behind it to unit tests.',
    ),
  ],
  sections: [
    section(
      'Defaults',
      ul([
        `Mode ${code('plan')} (the user asks to plan or list tests): read-only. Report the cases you would write, each with its source, and stop. Create, edit or delete no file.`,
        `Mode ${code('apply')} (default): write test files, fixtures and test helpers only. Never edit production code in a test-only request. A new test that fails because the code is wrong is a valid result: keep it and report the defect.`,
        'When the user asked for integration tests and a case is pure logic, test the contract here and name the logic cases a unit test would prove more cheaply. Do not switch layers silently.',
        "Use the real dependency in a disposable form: a temporary directory, the repo's test database or container, a local server on a free port. Never touch production endpoints, shared data or real credentials.",
        "Use the repo's existing harness. Add a container, service or library only with approval.",
      ]),
    ),
    section(
      'Checklist',
      checklist([
        [
          false,
          '1. Name the required contract or concrete risk: which module, collaborator and data cross the boundary. Read existing tests and omit behavior they already prove.',
        ],
        [
          false,
          '2. When needed, write the main round trip: act through your code, then read the effect back through the collaborator.',
        ],
        [
          false,
          '3. Add a failure case only for a failure the code handles or a named risk: constraint violation, timeout, malformed response, partial write, concurrent update.',
        ],
        [
          false,
          '4. Isolate each test: its own data, a rollback or temporary directory, cleanup that runs on failure too.',
        ],
        [
          false,
          '5. Run the tests. Keep a test that fails because the code is wrong and report the defect. Run again, in random order when the runner supports it, only when tests share a resource or depend on timing.',
        ],
      ]),
    ),
    section(
      'Pitfalls',
      ul([
        'Excess cases slow product changes. Repeating every branch of the logic through a real database makes each product change edit slow tests. Cover the contract once; leave the branches to unit tests.',
        'Mocking the collaborator the risk lives in, such as the database in a query test, tests nothing at this boundary.',
        'Keep the tests a named risk justifies: data loss on a failed write, lost updates under concurrency, idempotent retries, authorization at the API.',
        'Tests that share data or depend on order pass alone and fail in CI. Fixed sleeps hide timing bugs: poll for the condition with a timeout.',
        'An in-memory substitute with a different dialect (SQLite for PostgreSQL) can pass where production fails. Say so when you use one.',
      ]),
    ),
  ],
  validation: [
    p(
      'Done when each test leaves no data or files behind, uses no production service, external network or secret, maps to a listed contract behavior or risk, and passes or fails only because of a reported defect. In plan mode, done when the contract and cases are reported and no file changed.',
    ),
  ],
  pointers: [
    ul([
      `Read ${code('references/techniques.md')} when you set up the dependency, isolate data, or test failures and concurrency. It holds techniques, dos and avoids, and examples.`,
      `${code('templates/integration-test.md')}: optional skeleton.`,
    ]),
  ],
});
