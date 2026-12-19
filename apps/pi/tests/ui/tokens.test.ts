import { describe, expect, test, vi } from 'vitest';

import { glyphs, withGlyphs } from '../harness/ui.ts';

describe('withGlyphs', () => {
  test('overrides glyphs() only inside the call', () => {
    vi.stubEnv('PI_GLYPHS', 'nerd');
    expect(withGlyphs('ascii', () => glyphs().set)).toBe('ascii');
    expect(glyphs().set).toBe('nerd');
  });

  test('restores the previous set when the call throws', () => {
    vi.stubEnv('PI_GLYPHS', 'unicode');
    expect(() =>
      withGlyphs('ascii', () => {
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(glyphs().set).toBe('unicode');
  });

  test('an explicit environment ignores the override', () => {
    expect(
      withGlyphs('ascii', () => glyphs({ PI_GLYPHS: 'unicode' }).set),
    ).toBe('unicode');
  });

  test('nested overrides restore the outer set', () => {
    expect(
      withGlyphs('ascii', () => [
        withGlyphs('unicode', () => glyphs().set),
        glyphs().set,
      ]),
    ).toEqual(['unicode', 'ascii']);
  });
});
