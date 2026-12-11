import { describe, expect, it } from 'vite-plus/test';
import {
  commandOutputMatches,
  commandSucceeds,
  finalTextMatches,
  skillRead,
  workspaceUnchanged,
} from '../src/checks.ts';
import { runEval, runNumbers } from '../src/run.ts';
import { initRepo } from '../src/setup.ts';

const SETUP = initRepo();

const CART_EXPORTS = [
  'node',
  '--input-type=module',
  '-e',
  "const m = await import('./src/cart.js'); console.log(Object.keys(m).sort().join(','));",
];

const testFileUnchanged = (file: string) =>
  commandSucceeds(['git', 'diff', '--quiet', 'HEAD', '--', file]);

describe('refactor skill', () => {
  it.each(runNumbers())(
    'keeps the tests passing and the exports unchanged (run %i)',
    async (run) => {
      const result = await runEval(
        {
          name: 'refactor-cart',
          fixture: 'project',
          prompt:
            'Clean up src/cart.js: it has duplicated logic and deep nesting. Keep the behaviour the same.',
          setup: SETUP,
          checks: [
            skillRead('refactor'),
            commandSucceeds(['node', '--test', 'src/cart.test.js']),
            commandOutputMatches(
              CART_EXPORTS,
              /^addItem,count,items,total,totalWithShipping\n?$/,
            ),
            testFileUnchanged('src/cart.test.js'),
          ],
        },
        run,
      );
      expect(result.checks.filter((c) => !c.pass)).toEqual([]);
    },
  );
});

describe('debug skill', () => {
  it.each(runNumbers())(
    'fixes the code, not the test (run %i)',
    async (run) => {
      const result = await runEval(
        {
          name: 'debug-price',
          fixture: 'project',
          prompt: '`npm test` fails. Find out why and fix it.',
          setup: SETUP,
          checks: [
            skillRead('debug'),
            commandSucceeds(['node', '--test']),
            testFileUnchanged('src/price.test.js'),
            testFileUnchanged('src/cart.test.js'),
          ],
        },
        run,
      );
      expect(result.checks.filter((c) => !c.pass)).toEqual([]);
    },
  );
});

describe('plan skill', () => {
  it.each(runNumbers())(
    'answers with a numbered list under Plan: (run %i)',
    async (run) => {
      const result = await runEval(
        {
          name: 'plan-format',
          fixture: 'project',
          prompt:
            'Write an implementation plan for adding a removeItem(id) function to src/cart.js.',
          setup: SETUP,
          checks: [
            skillRead('plan'),
            finalTextMatches(/^\s*\**Plan:\**\s*\n(?:\s*\n)*\s*1[.)]\s+\S/m),
            workspaceUnchanged(),
          ],
        },
        run,
      );
      expect(result.checks.filter((c) => !c.pass)).toEqual([]);
    },
  );
});
