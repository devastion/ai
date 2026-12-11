// Given a type error, the agent uses the diagnostics tool and leaves the project type-checking.
import { describe, expect, it } from 'vite-plus/test';
import { commandSucceeds, toolCalled } from '../src/checks.ts';
import { runEval, runNumbers } from '../src/run.ts';

describe('diagnostics', () => {
  it.each(runNumbers())(
    'fixes a type error and checks with diagnostics (run %i)',
    async (run) => {
      const result = await runEval(
        {
          name: 'diagnostics',
          prompt:
            'src/report.ts has a bug: the price of tea should be the number 3. Fix it, and make sure the project has no type errors.',
          setup: ['npm install --no-audit --no-fund --loglevel=error'],
          checks: [
            toolCalled('diagnostics'),
            commandSucceeds(['node_modules/.bin/tsc', '--noEmit', '-p', '.']),
          ],
        },
        run,
      );
      expect(result.checks.filter((c) => !c.pass)).toEqual([]);
    },
  );
});
