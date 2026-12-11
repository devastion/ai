import { truncateToWidth, visibleWidth } from '@earendil-works/pi-tui';
import { blockLetters } from './letters.ts';

export interface BannerPaint {
  block(line: string, row: number, rows: number): string;
  plain(title: string): string;
}

const FIELD_GAP = '    ';

function center(line: string, width: number): string {
  const padding = Math.max(0, Math.floor((width - visibleWidth(line)) / 2));
  return `${' '.repeat(padding)}${line}`;
}

function heading(
  title: string,
  width: number,
  paint: BannerPaint,
): Array<string> {
  const blocks = blockLetters(title);
  const blocksWidth = blocks === undefined ? 0 : visibleWidth(blocks[0] ?? '');
  if (blocks === undefined || blocksWidth > width) {
    return [center(paint.plain(truncateToWidth(title, width)), width)];
  }
  const indent = ' '.repeat(Math.floor((width - blocksWidth) / 2));
  return blocks.map(
    (line, row) => `${indent}${paint.block(line, row, blocks.length)}`,
  );
}

function details(rows: Array<Array<string>>, width: number): Array<string> {
  return rows
    .filter((row) => row.length > 0)
    .flatMap((row) => {
      const joined = row.join(FIELD_GAP);
      return visibleWidth(joined) <= width
        ? [center(joined, width)]
        : row.map((field) => center(truncateToWidth(field, width), width));
    });
}

export function renderBanner(
  title: string,
  rows: Array<Array<string>>,
  width: number,
  paint: BannerPaint,
): Array<string> {
  if (width <= 0) {
    return [];
  }
  return [...heading(title, width, paint), '', ...details(rows, width), ''];
}
