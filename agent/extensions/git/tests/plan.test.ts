import { describe, expect, it } from 'vitest';

import { validateCommitPlan } from '../src/plan.ts';

describe('validateCommitPlan', () => {
  it('preserves ordered opaque IDs and exact messages without mutating input', () => {
    const snapshot = Object.freeze(['addition\nname', 'rename\u0000opaque']);
    const input = [
      { ids: ['rename\u0000opaque'], message: 'Fix rename\n\nExplain why.\n' },
      { ids: ['addition\nname'], message: 'Add file' },
    ];
    const result = validateCommitPlan(snapshot, input, 'imperative');

    expect(result).toStrictEqual({ ok: true, plan: input });
    expect(snapshot).toStrictEqual(['addition\nname', 'rename\u0000opaque']);

    expect(result.ok && result.plan[0]?.ids).not.toBe(input[0]?.ids);
  });

  it('rejects invalid snapshots, styles, plans, groups and coverage', () => {
    const cases: Array<[unknown, unknown, unknown, string]> = [
      [null, [], 'imperative', 'invalid-snapshot'],
      [[''], [], 'imperative', 'invalid-snapshot'],
      [['a', 'a'], [], 'imperative', 'duplicate-snapshot-id'],
      [['a'], [], 'other', 'invalid-style'],
      [['a'], null, 'imperative', 'invalid-plan'],
      [['a'], [], 'imperative', 'invalid-plan'],
      [['a'], [null], 'imperative', 'invalid-group'],
      [['a'], [{ ids: [], message: 'Add' }], 'imperative', 'invalid-group'],
      [['a'], [{ ids: ['a'], message: 4 }], 'imperative', 'invalid-group'],
      [['a'], [{ ids: ['b'], message: 'Add' }], 'imperative', 'unknown-id'],
      [['a'], [{ ids: [4], message: 'Add' }], 'imperative', 'unknown-id'],
      [['a'], [{ ids: ['a', 'a'], message: 'Add' }], 'imperative', 'duplicate-id'],
      [
        ['a'],
        [
          { ids: ['a'], message: 'Add' },
          { ids: ['a'], message: 'Fix' },
        ],
        'imperative',
        'duplicate-id',
      ],
      [['a', 'b'], [{ ids: ['a'], message: 'Add' }], 'imperative', 'missing-id'],
    ];
    for (const [snapshot, plan, style, code] of cases) {
      expect(validateCommitPlan(snapshot, plan, style)).toMatchObject({ ok: false, error: { code } });
    }
  });

  it('checks message structure, Unicode lengths and selected style', () => {
    const invalid: Array<[string, string]> = [
      ['', 'imperative'],
      ['  ', 'imperative'],
      ['\nAdd', 'imperative'],
      [`A${'😀'.repeat(72)}`, 'imperative'],
      [`Add\n\n${'x'.repeat(73)}`, 'imperative'],
      ['Add\nBody', 'imperative'],
      ['Add\r\n\r\nBody', 'imperative'],
      ['Add\u0000x', 'imperative'],
      ...['\r', '\v', '\f', '\u001C', '\u001D', '\u001E', '\u0085', '\u2028', '\u2029'].map(
        (separator): [string, string] => [`Add${separator}body`, 'imperative'],
      ),
      ['Add\uD800', 'imperative'],
      ['Add\n\n\uDC00', 'imperative'],
      ['Add.', 'imperative'],
      ['Add.  ', 'imperative'],
      ['feat: add.\t', 'conventional'],
      ['add item', 'imperative'],
      ['feat: add item', 'imperative'],
      ['Add item', 'conventional'],
      ['other: add item', 'conventional'],
      ['feat: ', 'conventional'],
      ['feat!: add item', 'conventional'],
      ['feat: add item\n\nBREAKING CHANGE: reason', 'conventional'],
    ];
    for (const [message, style] of invalid) {
      expect(validateCommitPlan(['id'], [{ ids: ['id'], message }], style)).toMatchObject({
        ok: false,
        error: { code: 'invalid-message', group: 0 },
      });
    }
    for (const [message, style] of [
      [`A${'😀'.repeat(71)}`, 'imperative'],
      ['Add 😀\n\nPreserve 𐐷 exactly', 'imperative'],
      ['feat(ui): add feature\n\nWhy this matters.\n', 'conventional'],
      ['fix(core)!: change API\n\nBREAKING CHANGE: clients must update', 'conventional'],
    ]) {
      expect(validateCommitPlan(['id'], [{ ids: ['id'], message }], style).ok).toStrictEqual(true);
    }
  });
});
