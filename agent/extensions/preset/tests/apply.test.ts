/* oxlint-disable require-await, no-useless-promise-resolve-reject, no-await-expression-member -- test doubles mirror pi's async, callback-heavy types */
import { describe, expect, it } from 'vitest';

import { applyPreset, unavailableReason } from '../src/apply.ts';
import type { ApplyDeps } from '../src/apply.ts';
import { ALL_MODELS, fakeRegistry, makeEntry } from './fixtures.ts';

type Calls = { models: string[]; thinking: string[]; confirms: string[] };

function deps(
  authed: string[],
  options: { known?: readonly string[]; answer?: boolean; setModel?: boolean } = {},
): [ApplyDeps<string>, Calls] {
  const calls: Calls = { models: [], thinking: [], confirms: [] };
  return [
    {
      registry: fakeRegistry(options.known ?? ALL_MODELS, authed),
      setModel: async (model) => {
        calls.models.push(model);
        return Promise.resolve(options.setModel ?? true);
      },
      setThinkingLevel: (level) => {
        calls.thinking.push(level);
      },
      confirm: async (title) => {
        calls.confirms.push(title);
        return Promise.resolve(options.answer ?? true);
      },
    },
    calls,
  ];
}

const FRESH = { confirmed: false, keepMainModel: false };

describe('applyPreset', () => {
  it('sets the main model and thinking', async () => {
    const [d, calls] = deps(['a']);
    const report = await applyPreset(d, makeEntry('a'), FRESH);

    expect(report).toMatchObject({ kind: 'applied', main: { provider: 'a', model: 'big' }, unavailable: [] });
    expect(calls).toMatchObject({ models: ['a/big'], thinking: ['high'] });
  });

  it('refuses without credentials and changes nothing', async () => {
    const [d, calls] = deps([]);
    const report = await applyPreset(d, makeEntry('a'), FRESH);

    expect(report).toStrictEqual({ kind: 'refused', reason: 'No credentials for a; run /login a or set its API key.' });
    expect(calls.models).toStrictEqual([]);
  });

  it('refuses when pi.setModel reports no credentials', async () => {
    const [d, calls] = deps(['a'], { setModel: false });
    const report = await applyPreset(d, makeEntry('a'), FRESH);

    expect(report.kind).toBe('refused');
    expect(calls.thinking).toStrictEqual([]);
  });

  it('refuses when the main model is not registered', async () => {
    const [d] = deps(['a'], { known: ['a/medium'] });

    await expect(applyPreset(d, makeEntry('a'), FRESH)).resolves.toMatchObject({ kind: 'refused' });
  });

  it('asks for confirmation once and stops on no', async () => {
    const entry = makeEntry('a', { confirm: 'Sure?' });
    const [no, noCalls] = deps(['a'], { answer: false });

    await expect(applyPreset(no, entry, FRESH)).resolves.toStrictEqual({ kind: 'declined' });
    expect(noCalls.models).toStrictEqual([]);

    const [yes, yesCalls] = deps(['a']);

    expect((await applyPreset(yes, entry, FRESH)).kind).toBe('applied');
    expect(yesCalls.confirms).toStrictEqual(['a']);

    const [again, againCalls] = deps(['a']);
    await applyPreset(again, entry, { confirmed: true, keepMainModel: false });

    expect(againCalls.confirms).toStrictEqual([]);
  });

  it('applies with one tier missing and lists it', async () => {
    const [d] = deps(['a'], { known: ['a/big', 'a/medium'] });
    const report = await applyPreset(d, makeEntry('a'), FRESH);

    expect(report).toMatchObject({ kind: 'applied', unavailable: ['cheap (model not registered)'] });
  });

  it('keeps the main model when told to, but still returns the tiers', async () => {
    const [d, calls] = deps(['a']);
    const report = await applyPreset(d, makeEntry('a'), { confirmed: false, keepMainModel: true });

    expect(report.kind).toBe('applied');
    expect(calls).toMatchObject({ models: [], thinking: [] });
  });
});

describe('unavailableReason', () => {
  it('names why a preset cannot be applied', () => {
    expect(unavailableReason(makeEntry('a'), fakeRegistry([], []))).toBe('a/big is not registered');
    expect(unavailableReason(makeEntry('a'), fakeRegistry(ALL_MODELS, []))).toContain('No credentials');
    expect(unavailableReason(makeEntry('a'), fakeRegistry(ALL_MODELS, ['a']))).toBeUndefined();
  });
});
