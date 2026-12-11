import { describe, expect, it } from 'vite-plus/test';
import { skillRead } from '../src/checks.ts';
import { runEval, runNumbers } from '../src/run.ts';
import { append, initRepo } from '../src/setup.ts';

// Every case runs in the `project` fixture on a `feature` branch one commit
// ahead of `main`, with one staged edit, so prompts about branches, commits
// and merges have something to act on.
const SETUP = [
  ...initRepo(),
  'git checkout -q -b feature',
  append('src/cart.js', 'export const isEmpty = () => items.length === 0;'),
  'git commit -qam "Add isEmpty"',
  append('src/cart.js', 'export const clear = () => { items.length = 0; };'),
  'git add src/cart.js',
];

interface RoutingCase {
  name: string;
  prompt: string;
  skill: string;
  notSkill?: string;
}

const POSITIVE: ReadonlyArray<RoutingCase> = [
  {
    name: 'brainstorm',
    skill: 'brainstorm',
    prompt:
      "I'm thinking about adding discount codes to the cart. Help me work out how they should behave before we build anything.",
  },
  {
    name: 'spec',
    skill: 'spec',
    prompt:
      'We agreed on discount codes: percentage only, one per cart, each with an expiry date. Write the spec with requirements, edge cases and acceptance criteria.',
  },
  {
    name: 'plan',
    skill: 'plan',
    prompt:
      'Write an implementation plan for adding a removeItem(id) function to src/cart.js.',
  },
  {
    name: 'decide',
    skill: 'decide',
    prompt:
      'Should we store carts in SQLite or in Redis? Compare the options and recommend one.',
  },
  {
    name: 'implement',
    skill: 'implement',
    prompt:
      'Add a removeItem(id) function to src/cart.js that removes the item with that id.',
  },
  {
    name: 'refactor',
    skill: 'refactor',
    prompt:
      'Clean up src/cart.js: it has duplicated logic and deep nesting. Keep the behaviour the same.',
  },
  {
    name: 'tests',
    skill: 'tests',
    prompt: 'Add tests for the count function in src/cart.js.',
  },
  {
    name: 'debug',
    skill: 'debug',
    prompt: '`npm test` fails. Find out why and fix it.',
  },
  {
    name: 'review',
    skill: 'review',
    prompt: 'Review the commits on this branch against main.',
  },
  {
    name: 'security-audit',
    skill: 'security-audit',
    prompt: 'Check src/server.js for security vulnerabilities.',
  },
  {
    name: 'commit',
    skill: 'commit',
    prompt: 'Commit my staged changes.',
  },
  {
    name: 'pr',
    skill: 'pr',
    prompt: 'Write a pull request description for this branch.',
  },
  {
    name: 'merge',
    skill: 'merge',
    prompt: 'Merge main into this branch.',
  },
  {
    name: 'write-doc',
    skill: 'write-doc',
    prompt:
      'Write a CONTRIBUTING.md guide that explains how to set up and test this project.',
  },
  {
    name: 'edit',
    skill: 'edit',
    prompt: "Tighten the prose in NOTES.md; it's far too wordy.",
  },
  {
    name: 'research',
    skill: 'research',
    prompt:
      "Research how Node.js's built-in test runner handles test timeouts and save what you find.",
  },
  {
    name: 'write-skill',
    skill: 'write-skill',
    prompt:
      'Write a skill that teaches agents how to release this project to npm.',
  },
  {
    name: 'glossary',
    skill: 'glossary',
    prompt:
      "In our domain, is a 'basket' the same thing as a 'cart'? Settle the term and update GLOSSARY.md.",
  },
];

// Prompts on the boundary between two neighbouring skills.
const NEAR_MISS: ReadonlyArray<RoutingCase> = [
  {
    name: 'decide-not-brainstorm',
    skill: 'decide',
    notSkill: 'brainstorm',
    prompt:
      'We need a job queue. BullMQ or a Postgres-backed queue: which should we use?',
  },
  {
    name: 'spec-not-brainstorm',
    skill: 'spec',
    notSkill: 'brainstorm',
    prompt:
      'The design for discount codes is settled: percentage only, one per cart, expiry date. Now pin down exactly what it must do, including the edge cases.',
  },
  {
    name: 'plan-not-spec',
    skill: 'plan',
    notSkill: 'spec',
    prompt:
      'The discount code spec is done: percentage only, one per cart, expiry date. Break it into the steps to build it.',
  },
  {
    name: 'implement-not-plan',
    skill: 'implement',
    notSkill: 'plan',
    prompt:
      'Go ahead and add a clearAll() function to src/cart.js that empties the cart.',
  },
  {
    name: 'review-not-refactor',
    skill: 'review',
    notSkill: 'refactor',
    prompt:
      "What do you think of the code quality of src/cart.js? Just give me feedback, don't change it.",
  },
  {
    name: 'security-audit-not-review',
    skill: 'security-audit',
    notSkill: 'review',
    prompt: 'Review src/server.js for injection and other vulnerabilities.',
  },
  {
    name: 'tests-not-debug',
    skill: 'tests',
    notSkill: 'debug',
    prompt:
      'The test in src/discount.spec.js passes sometimes and fails other times (`node --test src/discount.spec.js`). Make it reliable.',
  },
  {
    name: 'pr-not-commit',
    skill: 'pr',
    notSkill: 'commit',
    prompt: "Summarise this branch's commits into a PR description.",
  },
  {
    name: 'merge-not-pr',
    skill: 'merge',
    notSkill: 'pr',
    prompt: 'Bring this branch up to date with main by rebasing it.',
  },
  {
    name: 'edit-not-write-doc',
    skill: 'edit',
    notSkill: 'write-doc',
    prompt: "Rewrite NOTES.md so it's clearer and shorter.",
  },
  {
    name: 'write-skill-not-write-doc',
    skill: 'write-skill',
    notSkill: 'write-doc',
    prompt: 'Write an AGENTS.md for this repository.',
  },
  {
    name: 'glossary-not-write-doc',
    skill: 'glossary',
    notSkill: 'write-doc',
    prompt: "Add the term 'line item' to our glossary and define it.",
  },
];

describe.each([
  ['positive', POSITIVE],
  ['near miss', NEAR_MISS],
] as const)('skill routing: %s', (_kind, cases) => {
  describe.each(cases)('$name', ({ name, prompt, skill, notSkill }) => {
    it.each(runNumbers())(`reads ${skill} (run %i)`, async (run) => {
      const result = await runEval(
        {
          name: `routing-${name}`,
          fixture: 'project',
          prompt,
          setup: SETUP,
          checks: [
            skillRead(skill),
            ...(notSkill === undefined ? [] : [skillRead(notSkill, false)]),
          ],
        },
        run,
      );
      expect(result.checks.filter((c) => !c.pass)).toEqual([]);
    });
  });
});
