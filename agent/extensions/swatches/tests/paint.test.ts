import { stripTerminalSequences } from '@earendil-works/pi-tui';
import { describe, expect, it } from 'vitest';

import { findColors } from '../src/detect.ts';
import { paint } from '../src/paint.ts';

const ESC = '\u001B';

describe('paint', () => {
  it('wraps a light colour with black text', () => {
    expect(paint('colour #ff8800 here', findColors('colour #ff8800 here'))).toBe(
      `colour ${ESC}[48;2;255;136;0m${ESC}[38;2;0;0;0m#ff8800${ESC}[39;49m here`,
    );
  });

  it('uses white text on a dark colour and paints all eight digits', () => {
    expect(paint('#00008044', findColors('#00008044'))).toBe(
      `${ESC}[48;2;0;0;128m${ESC}[38;2;255;255;255m#00008044${ESC}[39;49m`,
    );
  });

  it('returns the input when there is no match', () => {
    expect(paint('plain', [])).toBe('plain');
  });

  it('gives back the input once ANSI is stripped', () => {
    const text = 'a #fff, #000080 and #11223344; issue #123 [x](#abc) `#abc`';
    const painted = paint(text, findColors(text));

    expect(painted).not.toBe(text);
    expect(stripTerminalSequences(painted)).toBe(text);
  });
});
