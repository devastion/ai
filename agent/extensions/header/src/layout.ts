import { gradientEnds, paint, rgbEscape, RESET_FG } from './colors.ts';
import type { ThemeLike } from './colors.ts';
import { gradient } from './gradient.ts';
import { LOGO_ROWS } from './logo.ts';
import type { HeaderState, Part } from './store.ts';

/** Width helpers from pi-tui, injected so this module stays free of pi imports. */
export type Measure = {
  readonly width: (text: string) => number;
  readonly truncate: (text: string, maxWidth: number) => string;
};

export type LayoutInput = {
  readonly state: HeaderState;
  /** The installed pi version; `undefined` shows the label alone. */
  readonly version: string | undefined;
};

export type View = { readonly theme: ThemeLike; readonly measure: Measure };

export const INFO_LABEL = 'agent';
const SEPARATOR_WIDTH = 2;

const HALF = 2;

function center(line: string, width: number, measure: Measure): string {
  const padding = Math.max(0, Math.floor((width - measure.width(line)) / HALF));
  return `${' '.repeat(padding)}${line}`;
}

function singleLine(text: string): string {
  return text.replaceAll(/[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/gu, ' ');
}

function infoLine(version: string | undefined, theme: ThemeLike): string {
  const label = theme.bold(paint(theme, 'accent', INFO_LABEL));
  return version === undefined || version === ''
    ? label
    : `${label}${paint(theme, 'dim', ` v${singleLine(version)}`)}`;
}

/** Gradient by column; spaces stay plain. Flat `accent` when the theme colours are not RGB-convertible. */
function logoRows(theme: ThemeLike, measure: Measure): string[] {
  const ends = gradientEnds(theme);
  const columns = measure.width(LOGO_ROWS[0]);
  if (ends === undefined) {
    return LOGO_ROWS.map((row) => paint(theme, 'accent', row));
  }
  const colors = gradient(ends.from, ends.to, columns);
  const mode = theme.getColorMode();
  return LOGO_ROWS.map((row) =>
    row
      .split('')
      .map((glyph, column) => {
        const color = colors[column];
        return glyph === ' ' || color === undefined
          ? glyph
          : `${rgbEscape(color, mode)}${glyph}${RESET_FG}`;
      })
      .join(''),
  );
}

function environmentLine(state: HeaderState, width: number, view: View): string | undefined {
  const { theme, measure } = view;
  const parts: ReadonlyArray<{
    readonly part: Part | undefined;
    readonly tone: 'syntaxFunction' | 'syntaxString' | 'warning';
  }> = [
    { part: state.os, tone: 'syntaxFunction' },
    { part: state.editor, tone: 'syntaxString' },
    { part: state.piBolt, tone: 'warning' },
  ];
  const shown: string[] = [];
  const separator = paint(theme, 'dim', ' '.repeat(SEPARATOR_WIDTH));
  for (const { part, tone } of parts) {
    if (part !== undefined) {
      const candidate = paint(theme, tone, `${singleLine(part.icon)} ${singleLine(part.label)}`);
      if (measure.width([...shown, candidate].join(separator)) <= width) {
        shown.push(candidate);
      }
    }
  }
  return shown.length === 0 ? undefined : shown.join(separator);
}

/** Pure: state and width in, styled lines out. Every line is at most `width` cells wide. */
export function buildLines(input: LayoutInput, width: number, view: View): string[] {
  const { theme, measure } = view;
  if (width <= 0) {
    return [];
  }
  const info = measure.truncate(infoLine(input.version, theme), width);
  const wide = width >= measure.width(LOGO_ROWS[0]);
  const lines = wide ? ['', ...logoRows(theme, measure), '', info] : ['', info];
  const env = input.state.ssh === 'active' ? undefined : environmentLine(input.state, width, view);
  const tail = env === undefined ? [] : ['', env];
  return [...lines, ...tail, ''].map((line) => center(line, width, measure));
}
