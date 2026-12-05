import { describe, expect, it } from 'vitest';

import { applyAction, emptyState } from '../src/state.ts';

describe('todo state', () => {
  it('allocates stable IDs and retains done items', () => {
    let state = applyAction(emptyState(), { action: 'set', items: ['a', 'b', 'c', 'd'].map((title) => ({ title })) });
    state = applyAction(state, { action: 'update', id: 1, status: 'done' });
    state = applyAction(state, { action: 'remove', id: 2 });
    state = applyAction(state, { action: 'add', items: [{ title: 'e' }] });

    expect(state.items.map((item) => item.id)).toStrictEqual([1, 3, 4, 5]);

    expect(state.items[0]?.status).toBe('done');
  });

  it('enforces progress and note rules without mutating state', () => {
    const original = applyAction(emptyState(), { action: 'add', items: [{ title: 'a' }, { title: 'b' }] });
    const state = applyAction(original, { action: 'update', id: 1, status: 'in_progress' });

    expect(() => applyAction(state, { action: 'update', id: 2, status: 'in_progress' })).toThrow(
      '#1 is in progress; mark it done, blocked or pending first.',
    );

    expect(() => applyAction(state, { action: 'update', id: 2, status: 'blocked' })).toThrow(
      'Blocked and cancelled items require a note.',
    );

    expect(original.items[0]?.status).toBe('pending');
  });

  it('protects unfinished user and plan items from set but permits individual removal', () => {
    for (const source of ['user', 'plan'] as const) {
      for (const status of ['pending', 'in_progress', 'blocked'] as const) {
        let state = applyAction(emptyState(), { action: 'add', source, items: [{ title: 'protected' }] });
        state = applyAction(state, {
          action: 'update',
          id: 1,
          status,
          ...(status === 'blocked' ? { note: 'waiting' } : {}),
        });

        expect(() => applyAction(state, { action: 'set', items: [] })).toThrow(
          source === 'plan' ? 'approved plan' : 'unfinished user todos',
        );

        expect(applyAction(state, { action: 'remove', id: 1 }).items).toStrictEqual([]);
      }
      for (const status of ['done', 'cancelled'] as const) {
        let state = applyAction(emptyState(), { action: 'add', source, items: [{ title: 'finished' }] });
        state = applyAction(state, {
          action: 'update',
          id: 1,
          status,
          ...(status === 'cancelled' ? { note: 'reason' } : {}),
        });

        expect(applyAction(state, { action: 'set', items: [] }).items).toStrictEqual([]);
      }
    }
  });

  it('enforces the item limit and protects unfinished plans', () => {
    const state = applyAction(emptyState(), {
      action: 'add',
      items: Array.from({ length: 50 }, () => ({ title: 'a' })),
    });

    expect(() => applyAction(state, { action: 'add', items: [{ title: 'overflow' }] })).toThrow(
      'A list may contain at most 50 items.',
    );

    const plan = applyAction(emptyState(), {
      action: 'add',
      source: 'plan',
      items: [{ title: 'step', verify: 'test' }],
    });

    expect(() => applyAction(plan, { action: 'set', items: [] })).toThrow('The list comes from an approved plan');
  });
});
