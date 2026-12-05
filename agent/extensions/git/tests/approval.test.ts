import { describe, expect, it } from 'vitest';

import { prepareApproval, capturePlan } from '../src/approval.ts';
import type { ApprovalPlan, ApprovalRequest } from '../src/approval.ts';

function oid(digit: string): string {
  return digit.repeat(40);
}
function plan(): ApprovalPlan {
  return {
    repository: '/repo/.git',
    worktree: '/repo',
    branch: 'refs/heads/main',
    baseOid: oid('1'),
    index: Uint8Array.of(0, 255),
    indexTreeOid: oid('3'),
    strategy: 'atomic',
    style: 'imperative',
    commits: [
      { treeOid: oid('2'), patch: Uint8Array.of(255, 0), message: Uint8Array.of(128, 10) },
      { treeOid: oid('3'), patch: Uint8Array.of(1, 2), message: Uint8Array.of(3, 4) },
    ],
  };
}

describe('plan approval', () => {
  it('binds every field and the order, preserving arbitrary bytes', () => {
    const original = plan();
    const authorization = prepareApproval(original).authorize({
      mode: 'tui',
      originalApproved: false,
      decision: 'approved',
    });

    expect(authorization?.consume(plan())).toStrictEqual(true);
    expect(authorization?.consume(plan())).toStrictEqual(false);

    const changes: ApprovalPlan[] = [
      { ...plan(), repository: '/other/.git' },
      { ...plan(), worktree: '/other' },
      { ...plan(), branch: 'refs/heads/other' },
      { ...plan(), baseOid: oid('4') },
      { ...plan(), index: Uint8Array.of(0, 254) },
      {
        ...plan(),
        indexTreeOid: oid('4'),
        commits: [plan().commits[0]!, { ...plan().commits[1]!, treeOid: oid('4') }],
      },
      { ...plan(), style: 'conventional' },
      { ...plan(), strategy: 'mono', commits: [{ ...plan().commits[1]! }] },
      { ...plan(), commits: [{ ...plan().commits[0]!, treeOid: oid('5') }, plan().commits[1]!] },
      { ...plan(), commits: [{ ...plan().commits[0]!, patch: Uint8Array.of(254, 0) }, plan().commits[1]!] },
      { ...plan(), commits: [{ ...plan().commits[0]!, message: Uint8Array.of(129, 10) }, plan().commits[1]!] },
      {
        ...plan(),
        commits: [
          { ...plan().commits[1]!, treeOid: oid('2') },
          { ...plan().commits[0]!, treeOid: oid('3') },
        ],
      },
    ];

    for (const changed of changes) {
      const token = prepareApproval(original).authorize({ mode: 'tui', originalApproved: false, decision: 'approved' });

      expect(token?.consume(changed)).toStrictEqual(false);
      expect(token?.consume(plan())).toStrictEqual(false);
    }
  });

  it('frames fields unambiguously and retains no mutable input', () => {
    const first = plan();
    const second = plan();
    first.commits = [
      { ...first.commits[0]!, patch: Uint8Array.of(1, 2), message: Uint8Array.of(3) },
      first.commits[1]!,
    ];
    second.commits = [
      { ...second.commits[0]!, patch: Uint8Array.of(1), message: Uint8Array.of(2, 3) },
      second.commits[1]!,
    ];

    expect(capturePlan(first).digest).not.toStrictEqual(capturePlan(second).digest);

    const authorization = prepareApproval(first).authorize({ mode: 'non-tui', originalApproved: false });
    const snapshot = prepareApproval(first).authorize({ mode: 'non-tui', originalApproved: false });
    const unchanged = structuredClone(first);
    const { digest } = capturePlan(first);
    first.index[0] = 9;
    first.commits[0]!.patch[0] = 9;

    expect(authorization?.consume(first)).toStrictEqual(false);
    expect(digest).not.toStrictEqual(capturePlan(first).digest);
    expect(snapshot?.consume(unchanged)).toStrictEqual(true);
  });

  it('requires explicit TUI approval unless originally preapproved; non-TUI is preapproved', () => {
    for (const decision of ['cancelled', 'unavailable'] as const) {
      expect(prepareApproval(plan()).authorize({ mode: 'tui', originalApproved: false, decision })).toBeUndefined();
      expect(prepareApproval(plan()).authorize({ mode: 'tui', originalApproved: true, decision })).toBeUndefined();
    }

    expect(
      prepareApproval(plan())
        .authorize({ mode: 'tui', originalApproved: true, decision: 'not-requested' })
        ?.consume(plan()),
    ).toStrictEqual(true);
    expect(
      prepareApproval(plan()).authorize({ mode: 'tui', originalApproved: false, decision: 'not-requested' }),
    ).toBeUndefined();
    expect(
      prepareApproval(plan()).authorize({ mode: 'non-tui', originalApproved: false })?.consume(plan()),
    ).toStrictEqual(true);
    expect(
      prepareApproval(plan()).authorize({ mode: 'non-tui', originalApproved: true })?.consume(plan()),
    ).toStrictEqual(true);
  });

  it('allows only one concurrent claimant and invalidates malformed attempts', async () => {
    const token = prepareApproval(plan()).authorize({ mode: 'non-tui', originalApproved: false });
    const results = await Promise.all([
      Promise.resolve().then(() => token?.consume(plan())),
      Promise.resolve().then(() => token?.consume(plan())),
    ]);

    expect(results).toStrictEqual([true, false]);

    const invalidated = prepareApproval(plan()).authorize({ mode: 'non-tui', originalApproved: false });

    expect(invalidated?.consume({ ...plan(), index: new Uint8Array() })).toStrictEqual(false);
    expect(invalidated?.consume(plan())).toStrictEqual(false);
  });

  it('captures before approval and permits only one authorization attempt', () => {
    const source = plan();
    const original = structuredClone(source);
    const challenge = prepareApproval(source);
    source.index[0] = 9;
    const request = { mode: 'tui', originalApproved: false, decision: 'approved' } as const;
    const token = challenge.authorize(request);

    expect(challenge.authorize(request)).toBeUndefined();
    expect(token?.consume(original)).toStrictEqual(true);

    const changed = prepareApproval(original);

    expect(changed.authorize(request)?.consume(source)).toStrictEqual(false);

    for (const decision of ['cancelled', 'unavailable'] as const) {
      const denied = prepareApproval(original);

      expect(denied.authorize({ mode: 'tui', originalApproved: true, decision })).toBeUndefined();
      expect(denied.authorize(request)).toBeUndefined();
    }
    const invalid = prepareApproval(original);

    expect(() => invalid.authorize({ mode: 'invalid' } as unknown as ApprovalRequest)).toThrow(
      'Invalid approval request',
    );
    expect(invalid.authorize(request)).toBeUndefined();
  });

  it('rejects malformed or ambiguous inputs', () => {
    for (const invalid of [
      { ...plan(), repository: '' },
      { ...plan(), worktree: '' },
      { ...plan(), branch: 'HEAD' },
      { ...plan(), branch: 'refs/heads/a..b' },
      { ...plan(), baseOid: 'abc' },
      { ...plan(), index: new Uint8Array() },
      { ...plan(), commits: [] },
      { ...plan(), indexTreeOid: oid('4') },
      { ...plan(), strategy: 'mono' },
      { ...plan(), style: 'unknown' },
    ]) {
      expect(() => capturePlan(invalid as ApprovalPlan)).toThrow(/Invalid|Expected|Final/u);
    }

    expect(() =>
      prepareApproval(plan()).authorize({
        mode: 'tui',
        originalApproved: false,
        decision: 'yes',
      } as unknown as ApprovalRequest),
    ).toThrow('Invalid approval request');
  });
});
