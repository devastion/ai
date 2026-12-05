/** Two lines from items: drop order, truncation. Widths come from the injected `Measure`. */

export type ItemId =
  | 'path'
  | 'branch'
  | 'badges'
  | 'diff'
  | 'skills'
  | 'name'
  | 'model'
  | 'thinking'
  | 'context'
  | 'cache'
  | 'tokens'
  | 'cost'
  | 'rate'
  | 'rate-extra'
  | 'stopwatch'
  | 'statuses';

export type Item = { readonly id: ItemId; readonly text: string };

export type LineSpec = { readonly left: readonly Item[]; readonly right: readonly Item[] };

/** The pi-tui width helpers; they understand ANSI codes and wide characters. */
export type Measure = {
  readonly width: (text: string) => number;
  readonly truncate: (text: string, maxWidth: number, ellipsis: string) => string;
};

/** Lowest priority first. Everything else is never removed. */
export const DROP_ORDER: readonly ItemId[] = [
  'rate-extra',
  'statuses',
  'stopwatch',
  'tokens',
  'rate',
  'skills',
  'name',
  'diff',
];

const GAP = 2;
const ELLIPSIS = '…';

function join(items: readonly Item[]): string {
  return items.map((item) => item.text).join(' ');
}

type Frame = { readonly width: number; readonly measure: Measure };

function fits(left: string, right: string, frame: Frame): boolean {
  const leftWidth = frame.measure.width(left);
  const rightWidth = frame.measure.width(right);
  const gap = leftWidth === 0 || rightWidth === 0 ? 0 : GAP;
  return leftWidth + gap + rightWidth <= frame.width;
}

function dropUntilFit(spec: LineSpec, frame: Frame): LineSpec {
  let current = spec;
  for (const id of DROP_ORDER) {
    if (fits(join(current.left), join(current.right), frame)) {
      break;
    }
    current = {
      left: current.left.filter((item) => item.id !== id),
      right: current.right.filter((item) => item.id !== id),
    };
  }
  return current;
}

function fitLine(spec: LineSpec, frame: Frame): string {
  const { width, measure } = frame;
  const { left, right } = dropUntilFit(spec, frame);
  const leftText = join(left);
  const rightText = join(right);
  const rightWidth = measure.width(rightText);
  if (rightWidth === 0) {
    return measure.truncate(leftText, width, ELLIPSIS);
  }
  // When the right group cannot fit by itself, truncate it rather than showing the left group.
  const fittedRight = rightWidth > width ? measure.truncate(rightText, width, ELLIPSIS) : rightText;
  const occupied = measure.width(fittedRight);
  const budget = width - GAP - occupied;
  const fittedLeft =
    rightWidth > width || budget <= 0 ? '' : measure.truncate(leftText, budget, ELLIPSIS);
  const spaces = width - measure.width(fittedLeft) - occupied;
  return `${fittedLeft}${' '.repeat(spaces)}${fittedRight}`;
}

/** One string per line, none wider than `width`. */
export function layout(lines: readonly LineSpec[], width: number, measure: Measure): string[] {
  return lines.map((spec) => (width <= 0 ? '' : fitLine(spec, { width, measure })));
}
