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
  return frame.measure.width(left) + GAP + frame.measure.width(right) <= frame.width;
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

/** The groups still do not fit: truncate the left group, keep the right one intact. */
function squeeze(left: string, right: string, frame: Frame): string {
  const { width, measure } = frame;
  const rightWidth = measure.width(right);
  const budget = width - GAP - rightWidth;
  if (right === '') {
    return measure.truncate(left, width, ELLIPSIS);
  }
  if (budget < 1) {
    return measure.truncate(`${left}${' '.repeat(GAP)}${right}`, width, ELLIPSIS);
  }
  const truncated = measure.truncate(left, budget, ELLIPSIS);
  return `${truncated}${' '.repeat(width - measure.width(truncated) - rightWidth)}${right}`;
}

function fitLine(spec: LineSpec, frame: Frame): string {
  const { width, measure } = frame;
  const { left, right } = dropUntilFit(spec, frame);
  const leftText = join(left);
  const rightText = join(right);
  if (!fits(leftText, rightText, frame)) {
    return squeeze(leftText, rightText, frame);
  }
  if (rightText === '') {
    return leftText;
  }
  const spaces = width - measure.width(leftText) - measure.width(rightText);
  return `${leftText}${' '.repeat(spaces)}${rightText}`;
}

/** One string per line, none wider than `width`. */
export function layout(lines: readonly LineSpec[], width: number, measure: Measure): string[] {
  return lines.map((spec) => (width <= 0 ? '' : fitLine(spec, { width, measure })));
}
