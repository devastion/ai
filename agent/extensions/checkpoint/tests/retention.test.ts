/* oxlint-disable vitest/prefer-to-be-truthy, vitest/prefer-to-be-falsy, vitest/prefer-to-be -- boolean results are asserted with toStrictEqual on the value */
import { describe, expect, it } from 'vitest';

import type { SnapshotRecord } from '../src/list.ts';
import { gcDue, planRewrite, staleSessions } from '../src/retention.ts';

const DAY = 86_400;

function chainOf(length: number): SnapshotRecord[] {
  return Array.from({ length }, (_, index) => ({
    commit: `c${String(index)}`,
    tree: `t${String(index)}`,
    time: index,
    message: `m${String(index)}`,
  }));
}

describe('planRewrite', () => {
  it('returns nothing while the chain fits', () => {
    expect(planRewrite(chainOf(100), 100)).toBeUndefined();
    expect(planRewrite(chainOf(3), 100)).toBeUndefined();
  });

  it('keeps the newest commits, oldest first, with the same trees', () => {
    const plan = planRewrite(chainOf(101), 100);
    expect(plan).toHaveLength(100);
    expect(plan?.at(0)?.tree).toBe('t1');
    expect(plan?.at(-1)?.tree).toBe('t100');
  });
});

describe('staleSessions', () => {
  const now = 100 * DAY;
  const refs = [
    { sessionId: 'old', time: now - 15 * DAY },
    { sessionId: 'edge', time: now - 14 * DAY },
    { sessionId: 'fresh', time: now - DAY },
    { sessionId: 'current', time: now - 90 * DAY },
  ];

  it('lists refs older than the limit, never the current session', () => {
    expect(staleSessions(refs, now, 14, 'current')).toStrictEqual(['old']);
  });
});

describe('gcDue', () => {
  it('runs when never run, or a day has passed', () => {
    expect(gcDue(undefined, 1000)).toStrictEqual(true);
    expect(gcDue(1000, 1000 + DAY - 1)).toStrictEqual(false);
    expect(gcDue(1000, 1000 + DAY)).toStrictEqual(true);
  });
});
