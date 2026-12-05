import { describe, expect, it } from 'vitest';

import type { CaseOutcome } from '../src/runs.ts';
import { aggregate, casePassed, formatRates } from '../src/runs.ts';

function o(mode: string, passed: boolean): CaseOutcome {
  return { skill: 's', evalSlug: 'e', mode, passed };
}

describe('runs', () => {
  it('casePassed needs assertions and no failures', () => {
    expect([
      casePassed({ failed: 0, total: 2 }),
      casePassed({ failed: 1, total: 2 }),
      casePassed({ failed: 0, total: 0 }),
    ]).toStrictEqual([true, false, false]);
  });

  it('aggregates per skill, case and mode', () => {
    const rates = aggregate([o('with_skill', true), o('with_skill', false), o('without_skill', false)]);

    expect(rates).toStrictEqual([
      { skill: 's', evalSlug: 'e', mode: 'with_skill', passes: 1, runs: 2 },
      { skill: 's', evalSlug: 'e', mode: 'without_skill', passes: 0, runs: 1 },
    ]);
    expect(formatRates(rates)).toMatch(/s\/e \[with_skill\]: 1\/2 \(50%\)/u);
  });
});
