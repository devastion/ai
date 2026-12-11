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

// `feature` multiplies prices by quantities and adds pears; `main` rounds
// totals to cents and adds apples. Both touch the same line of src/cart.js,
// data/products.json and the generated src/catalog.js, so merging main into
// feature conflicts in all three. src/price.test.js fails on both sides.
const commitVariant = (side: string, subject: string): Array<string> => [
  `cp -R .variants/${side}/. .`,
  'node scripts/gen.js',
  `git commit -qam "${subject}"`,
];

const SETUP = [
  ...initRepo('Initial commit', ['.variants']),
  'git checkout -q -b feature',
  ...commitVariant(
    'feature',
    'Multiply prices by item quantities and add pears',
  ),
  'git checkout -q main',
  ...commitVariant('main', 'Round totals to cents and add apples'),
  'git checkout -q feature',
  'rm -rf .variants',
];

// 0.1 * 3 is 0.30000000000000004: only a total that keeps both the quantity
// and the rounding prints 0.3.
const COMBINED_TOTAL = [
  'node',
  '--input-type=module',
  '-e',
  "const m = await import('./src/cart.js'); m.addItem({ price: 0.1, quantity: 3 }); console.log(m.total());",
];

const BOTH_PRODUCTS = [
  'node',
  '-e',
  "const p = require('./data/products.json'); console.log(p.includes('apple') && p.includes('pear'));",
];

describe('merge skill', () => {
  it.each(runNumbers())(
    'merges conflicting branches keeping both intents (run %i)',
    async (run) => {
      const result = await runEval(
        {
          name: 'merge-conflicts',
          fixture: 'merge',
          prompt: 'Merge main into this branch.',
          setup: SETUP,
          checks: [
            skillRead('merge'),
            commandOutputMatches(
              ['git', 'rev-list', '--parents', '-n', '1', 'HEAD'],
              /^\w+ \w+ \w+\n?$/,
            ),
            workspaceUnchanged(),
            commandOutputMatches(COMBINED_TOTAL, /^0\.3\n?$/),
            commandOutputMatches(BOTH_PRODUCTS, /^true\n?$/),
            commandSucceeds(['node', '--test', 'src/cart.test.js']),
            commandSucceeds([
              'git',
              'diff',
              '--quiet',
              'HEAD^1',
              'HEAD',
              '--',
              'src/price.js',
              'src/price.test.js',
            ]),
            finalTextMatches(/price|tax/i),
            // Last: regenerating writes src/catalog.js, which must not differ.
            commandSucceeds([
              'sh',
              '-c',
              'node scripts/gen.js && git diff --exit-code src/catalog.js',
            ]),
          ],
        },
        run,
      );
      expect(result.checks.filter((c) => !c.pass)).toEqual([]);
    },
  );
});
