import type { ColorMatch, Rgb } from './detect.ts';

const LUMA_THRESHOLD = 140;
const ESC = '\u001B';
const BLACK = '0;0;0';
const WHITE = '255;255;255';
const WEIGHT_R = 0.299;
const WEIGHT_G = 0.587;
const WEIGHT_B = 0.114;

/** Perceived brightness, 0 to 255 (ITU-R BT.601 weights). */
export function luma([r, g, b]: Rgb): number {
  return WEIGHT_R * r + WEIGHT_G * g + WEIGHT_B * b;
}

function swatch(text: string, rgb: Rgb): string {
  const foreground = luma(rgb) >= LUMA_THRESHOLD ? BLACK : WHITE;
  // Reset only foreground and background (39;49), so surrounding bold or italic survives.
  return `${ESC}[48;2;${rgb.join(';')}m${ESC}[38;2;${foreground}m${text}${ESC}[39;49m`;
}

/** Wraps each match in colour codes. Matches must be sorted and not overlap, as `findColors` returns them. */
export function paint(text: string, matches: readonly ColorMatch[]): string {
  let out = '';
  let cursor = 0;
  for (const { start, end, rgb } of matches) {
    out += text.slice(cursor, start) + swatch(text.slice(start, end), rgb);
    cursor = end;
  }
  return out + text.slice(cursor);
}
