/**
 * Theme access, all in one place. VERIFIED against @earendil-works/pi-coding-agent 1.7.0
 * (`theme-tokens.d.ts`, `theme.d.ts`):
 * - `accent`, `dim`, `warning`, `syntaxKeyword`, `syntaxFunction` and `syntaxString` are foreground tokens.
 * - `Theme.getFgAnsi(token)` returns the opening escape sequence:
 *   `ESC[38;2;r;g;bm` (truecolor), `ESC[38;5;Nm` (256), `ESC[3Xm` / `ESC[9Xm` (16), or `ESC[39m` for
 *   a token left at the terminal default. A dim token adds `ESC[2m`. `parseAnsiColor` reads these.
 * - `Theme.getColorMode()` is `"truecolor"` or `"256color"`: the terminal's output capability.
 * - Pi 1.8 exposes `Theme.colors`, but resolves terminal-default tokens to estimated colours; parsing
 *   the ANSI preserves the flat fallback for those tokens and compatibility with Pi 1.7.
 */
import type { ThemeColor } from '@earendil-works/pi-coding-agent';

import { nearestIndex, paletteToRgb } from './palette.ts';
import type { Rgb } from './palette.ts';

export type Tone =
  | 'accent'
  | 'dim'
  | 'warning'
  | 'syntaxKeyword'
  | 'syntaxFunction'
  | 'syntaxString';

const TOKENS: Readonly<Record<Tone, ThemeColor>> = {
  accent: 'accent',
  dim: 'dim',
  warning: 'warning',
  syntaxKeyword: 'syntaxKeyword',
  syntaxFunction: 'syntaxFunction',
  syntaxString: 'syntaxString',
};

export type ColorMode = 'truecolor' | '256color';

/** The slice of pi's `Theme` that the header uses. */
export type ThemeLike = {
  readonly fg: (color: ThemeColor, text: string) => string;
  readonly bold: (text: string) => string;
  readonly getFgAnsi: (color: ThemeColor) => string;
  readonly getColorMode: () => ColorMode;
};

const ESC = '\u001B';
const TRUECOLOR = new RegExp(`${ESC}\\[38;2;(?<r>\\d+);(?<g>\\d+);(?<b>\\d+)m`, 'u');
const INDEXED = new RegExp(`${ESC}\\[38;5;(?<index>\\d+)m`, 'u');
const BASIC = new RegExp(`${ESC}\\[(?<code>3[0-7]|9[0-7])m`, 'u');
// SGR 30–37 are palette indexes 0–7 and SGR 90–97 are 8–15.
const NORMAL_OFFSET = 30;
const BRIGHT_OFFSET = 82;
const BRIGHT_FIRST = 90;
const CHANNEL_MAX = 255;

export function paint(theme: ThemeLike, tone: Tone, text: string): string {
  return theme.fg(TOKENS[tone], text);
}

function fromTruecolor(ansi: string): Rgb | undefined {
  const groups = TRUECOLOR.exec(ansi)?.groups;
  if (groups === undefined) {
    return undefined;
  }
  const channels = [groups['r'], groups['g'], groups['b']].map(Number);
  const [red, green, blue] = channels;
  return red === undefined ||
    green === undefined ||
    blue === undefined ||
    channels.some((channel) => channel > CHANNEL_MAX)
    ? undefined
    : [red, green, blue];
}

function fromIndexed(ansi: string): Rgb | undefined {
  const index = INDEXED.exec(ansi)?.groups?.['index'];
  return index === undefined ? undefined : paletteToRgb(Number(index));
}

function fromBasic(ansi: string): Rgb | undefined {
  const code = BASIC.exec(ansi)?.groups?.['code'];
  if (code === undefined) {
    return undefined;
  }
  const sgr = Number(code);
  return paletteToRgb(sgr >= BRIGHT_FIRST ? sgr - BRIGHT_OFFSET : sgr - NORMAL_OFFSET);
}

/** RGB of an SGR foreground sequence; `undefined` for the default colour or an unknown format. */
export function parseAnsiColor(ansi: string): Rgb | undefined {
  return fromTruecolor(ansi) ?? fromIndexed(ansi) ?? fromBasic(ansi);
}

/** Gradient end points, or `undefined` when either token has no usable colour (flat fallback). */
export function gradientEnds(theme: ThemeLike): { from: Rgb; to: Rgb } | undefined {
  const from = parseAnsiColor(theme.getFgAnsi(TOKENS.accent));
  const to = parseAnsiColor(theme.getFgAnsi(TOKENS.syntaxKeyword));
  return from === undefined || to === undefined ? undefined : { from, to };
}

/** Foreground escape for `rgb`, rounded to the nearest palette index on a 256-colour terminal. */
export function rgbEscape(rgb: Rgb, mode: ColorMode): string {
  return mode === 'truecolor'
    ? `${ESC}[38;2;${rgb[0]};${rgb[1]};${rgb[2]}m`
    : `${ESC}[38;5;${nearestIndex(rgb)}m`;
}

export const RESET_FG = `${ESC}[39m`;
