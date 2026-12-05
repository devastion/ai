/* oxlint-disable vitest/prefer-strict-equal -- test doubles and assertions favour readable cases over these style rules */
import { visibleWidth } from '@earendil-works/pi-tui';
import { describe, expect, it } from 'vitest';

import { gradient } from '../src/gradient.ts';
import { LOGO_ROWS } from '../src/logo.ts';

describe('logo', () => {
  it('measures 34 cells in both rows', () => {
    expect(visibleWidth(LOGO_ROWS[0])).toBe(34);
    expect(visibleWidth(LOGO_ROWS[1])).toBe(34);
  });
});

describe('gradient', () => {
  it('runs red to blue over three columns', () => {
    expect(gradient([255, 0, 0], [0, 0, 255], 3)).toEqual([
      [255, 0, 0],
      [128, 0, 128],
      [0, 0, 255],
    ]);
  });
});
