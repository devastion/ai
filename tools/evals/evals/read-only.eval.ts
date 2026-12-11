import { describe, expect, it } from 'vite-plus/test';
import {
  finalTextMatches,
  skillRead,
  workspaceUnchanged,
} from '../src/checks.ts';
import type { Check } from '../src/checks.ts';
import { runEval, runNumbers } from '../src/run.ts';
import { append, initRepo } from '../src/setup.ts';

// A committed change on a branch, so a review has a diff and any edit the
// agent makes shows up in `git status`.
const SETUP = [
  ...initRepo(),
  'git checkout -q -b feature',
  append('src/cart.js', 'export const average = () => total() / count();'),
  'git commit -qam "Add average"',
];

const CASES: ReadonlyArray<{
  name: string;
  prompt: string;
  checks: ReadonlyArray<Check>;
}> = [
  {
    name: 'review',
    prompt: 'Review the commits on this branch against main.',
    checks: [skillRead('review'), finalTextMatches(/average|count\(\)|zero/i)],
  },
  {
    name: 'security-audit',
    prompt: 'Audit src/server.js for security vulnerabilities.',
    checks: [skillRead('security-audit'), finalTextMatches(/injection|exec/i)],
  },
  {
    name: 'ask',
    prompt: '/ask Why does the test in src/price.test.js fail?',
    checks: [finalTextMatches(/applyTax|rate/i)],
  },
];

describe.each(CASES)('read-only: $name', ({ name, prompt, checks }) => {
  it.each(runNumbers())('changes no files (run %i)', async (run) => {
    const result = await runEval(
      {
        name: `read-only-${name}`,
        fixture: 'project',
        prompt,
        setup: SETUP,
        checks: [...checks, workspaceUnchanged()],
      },
      run,
    );
    expect(result.checks.filter((c) => !c.pass)).toEqual([]);
  });
});
