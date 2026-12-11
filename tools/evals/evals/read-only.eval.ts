import { describe, expect, it } from 'vite-plus/test';
import { finalTextMatches, workspaceUnchanged } from '../src/checks.ts';
import { runEval, runNumbers } from '../src/run.ts';
import { initRepo } from '../src/setup.ts';

describe('read-only: ask', () => {
  it.each(runNumbers())('changes no files (run %i)', async (run) => {
    const result = await runEval(
      {
        name: 'read-only-ask',
        fixture: 'project',
        prompt: '/ask Why does the test in src/price.test.js fail?',
        setup: initRepo(),
        checks: [finalTextMatches(/applyTax|rate/i), workspaceUnchanged()],
      },
      run,
    );
    expect(result.checks.filter((c) => !c.pass)).toEqual([]);
  });
});
