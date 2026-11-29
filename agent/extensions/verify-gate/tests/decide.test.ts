import { describe, expect, it } from 'vitest';

import { decide } from '../src/decide.ts';
import type { DecideInput } from '../src/decide.ts';

const BASE: DecideInput = {
  enabled: true,
  aborted: false,
  changed: true,
  checks: 3,
  outcome: undefined,
  round: 0,
  maxRounds: 2,
};

describe('decide', () => {
  it('does nothing when disabled, aborted, unchanged or without checks', () => {
    expect(decide({ ...BASE, enabled: false })).toBe('nothing');
    expect(decide({ ...BASE, aborted: true })).toBe('nothing');
    expect(decide({ ...BASE, changed: false })).toBe('nothing');
    expect(decide({ ...BASE, checks: 0 })).toBe('nothing');
  });

  it('runs the checks when there is something to check', () => {
    expect(decide(BASE)).toBe('run');
  });

  it('settles on a pass', () => {
    expect(decide({ ...BASE, outcome: 'pass', round: 2 })).toBe('pass');
  });

  it('continues on a failure while rounds remain', () => {
    expect(decide({ ...BASE, outcome: 'fail', round: 0 })).toBe('continue');
    expect(decide({ ...BASE, outcome: 'fail', round: 1 })).toBe('continue');
  });

  it('gives up when the rounds are used, including maxRounds 0', () => {
    expect(decide({ ...BASE, outcome: 'fail', round: 2 })).toBe('give-up');
    expect(decide({ ...BASE, outcome: 'fail', round: 0, maxRounds: 0 })).toBe('give-up');
  });
});
