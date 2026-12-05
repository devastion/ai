/* oxlint-disable require-await, no-useless-promise-resolve-reject -- test doubles mirror pi's async, callback-heavy types */
import { describe, expect, it } from 'vitest';

import { loadPresets, parsePreset } from '../src/load.ts';
import { makePreset } from './fixtures.ts';

describe('parsePreset', () => {
  it('accepts a valid preset', () => {
    expect(parsePreset(makePreset('a'))).toStrictEqual({ value: makePreset('a') });
  });

  it.each([
    ['not an object', 'x'],
    ['no description', { ...makePreset('a'), description: 1 }],
    ['bad main tier', { ...makePreset('a'), main: { tier: 'huge' } }],
    ['bad thinking', { ...makePreset('a'), main: { tier: 'mid', thinking: 'loud' } }],
    ['missing tier', { ...makePreset('a'), tiers: { strong: { provider: 'a', model: 'x' } } }],
    ['bad confirm', { ...makePreset('a'), confirm: 3 }],
  ])('rejects %s', (_label, raw) => {
    expect(parsePreset(raw)).toHaveProperty('error');
  });
});

function ok(value: unknown): () => Promise<{ kind: 'ok'; value: unknown }> {
  return async () => {
    const file = await Promise.resolve({ kind: 'ok' as const, value });
    return file;
  };
}

describe('loadPresets', () => {
  it('lets a project preset replace the global one whole', async () => {
    const reads = new Map<string, unknown>([
      ['g', { a: makePreset('a'), b: makePreset('b') }],
      ['p', { a: makePreset('a', { description: 'project' }) }],
    ]);
    const result = await loadPresets({
      globalPath: 'g',
      projectPath: 'p',
      read: async (path) => ok(reads.get(path))(),
    });

    expect(result.presets.get('a')).toMatchObject({ source: 'project', preset: { description: 'project' } });
    expect(result.presets.get('b')?.source).toBe('global');
    expect(result.warnings).toStrictEqual([]);
  });

  it('skips an invalid preset with one warning naming it', async () => {
    const result = await loadPresets({
      globalPath: 'g',
      read: ok({ good: makePreset('a'), bad: { description: 'x' } }),
    });

    expect([...result.presets.keys()]).toStrictEqual(['good']);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('"bad"');
  });

  it('skips an invalid file without throwing', async () => {
    const result = await loadPresets({
      globalPath: 'g',
      read: async () => Promise.resolve({ kind: 'invalid' as const, error: new Error('x') }),
    });

    expect(result.presets.size).toBe(0);
    expect(result.warnings).toHaveLength(1);
  });

  it('is silent when the file is missing', async () => {
    const result = await loadPresets({
      globalPath: 'g',
      read: async () => Promise.resolve({ kind: 'missing' as const }),
    });

    expect(result.warnings).toStrictEqual([]);
  });
});
