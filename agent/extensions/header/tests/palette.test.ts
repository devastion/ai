/* oxlint-disable vitest/no-conditional-in-test, vitest/prefer-strict-equal -- test doubles and assertions favour readable cases over these style rules */
import { describe, expect, it } from 'vitest';

import { nearestIndex, paletteToRgb, rgbToHex } from '../src/palette.ts';

describe('palette', () => {
  it('maps index 196 to #ff0000', () => {
    const rgb = paletteToRgb(196);
    expect(rgb === undefined ? undefined : rgbToHex(rgb)).toBe('#ff0000');
  });

  it('maps bright red (9) to the xterm value', () => {
    expect(paletteToRgb(9)).toEqual([255, 0, 0]);
    expect(paletteToRgb(1)).toEqual([128, 0, 0]);
  });

  it('maps the grey ramp', () => {
    expect(paletteToRgb(232)).toEqual([8, 8, 8]);
    expect(paletteToRgb(255)).toEqual([238, 238, 238]);
  });

  it('rejects indexes outside 0-255', () => {
    expect(paletteToRgb(256)).toBeUndefined();
    expect(paletteToRgb(-1)).toBeUndefined();
    expect(paletteToRgb(1.5)).toBeUndefined();
  });

  it('rounds to the nearest 256-colour index', () => {
    expect(nearestIndex([255, 0, 0])).toBe(196);
    expect(nearestIndex([250, 5, 3])).toBe(196);
    expect(nearestIndex([10, 10, 10])).toBe(232);
  });
});
