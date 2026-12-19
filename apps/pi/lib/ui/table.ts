import type { Theme } from '@earendil-works/pi-coding-agent';
import { visibleWidth } from '@earendil-works/pi-tui';

import { fit, pad } from './layout.ts';
import { styles } from './style.ts';
import { glyphs } from './tokens.ts';

export interface TableColumn {
  header: string;
  width: number | 'flex';
  align?: 'left' | 'right';
}

export interface TableOptions {
  selected?: number;
  empty?: string;
}

const gap = '  ';

function cell(text: string, size: number, align: 'left' | 'right'): string {
  if (align === 'left') {
    return pad(text, size);
  }
  const line = fit(text, size);
  return ' '.repeat(Math.max(0, size - visibleWidth(line))) + line;
}

// Cells arrive styled, so only the marker is coloured; wrapping a styled cell would end its colour early.
export function table(
  theme: Theme,
  width: number,
  columns: ReadonlyArray<TableColumn>,
  rows: ReadonlyArray<ReadonlyArray<string>>,
  { selected, empty = '' }: TableOptions = {},
): Array<string> {
  const size = Math.max(0, Math.floor(width));
  if (!size) {
    return [];
  }
  const g = glyphs();
  const s = styles(theme);
  const gutter = selected === undefined ? 0 : visibleWidth(g.marker) + 1;
  const fixed = columns.reduce(
    (sum, column) =>
      sum +
      (column.width === 'flex' ? 0 : Math.max(0, Math.floor(column.width))),
    0,
  );
  const gaps = Math.max(0, columns.length - 1) * gap.length;
  const flex = Math.max(1, size - fixed - gaps - gutter);
  const flexCount = columns.filter(({ width }) => width === 'flex').length;
  // Flex columns share the room evenly; the first ones take the remainder.
  let flexIndex = 0;
  const widths = columns.map((column) => {
    if (column.width !== 'flex') {
      return Math.max(0, Math.floor(column.width));
    }
    const share =
      Math.floor(flex / flexCount) + (flexIndex < flex % flexCount ? 1 : 0);
    flexIndex++;
    return share;
  });
  const line = (cells: ReadonlyArray<string>) =>
    columns
      .map(({ align = 'left' }, index) =>
        cell(cells[index] ?? '', widths[index] ?? 0, align),
      )
      .join(gap);
  const blank = ' '.repeat(gutter);
  const header = fit(
    blank + s.meta(line(columns.map(({ header: text }) => text))),
    size,
  );
  if (!rows.length) {
    return [header, ...(empty ? [fit(s.meta(empty), size)] : [])];
  }
  return [
    header,
    ...rows.map((cells, index) => {
      const mark = gutter
        ? index === selected
          ? `${s.accent(g.marker)} `
          : blank
        : '';
      return fit(mark + line(cells), size);
    }),
  ];
}
