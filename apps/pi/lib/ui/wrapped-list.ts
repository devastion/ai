import type { Theme } from '@earendil-works/pi-coding-agent';
import {
  matchesKey,
  visibleWidth,
  wrapTextWithAnsi,
} from '@earendil-works/pi-tui';
import type { KeybindingsManager } from '@earendil-works/pi-tui';

import { printableKey } from './key-hints.ts';
import { fit } from './layout.ts';
import { scrollOffset } from './scroll.ts';
import { markRow } from './search.ts';
import type { Mark, Range } from './search.ts';
import { styles } from './style.ts';
import { glyphs } from './tokens.ts';

export class ListCursor {
  selected = 0;
  offset = 0;

  clamp(total: number, rows: number): void {
    this.selected = Math.max(0, Math.min(this.selected, total - 1));
    this.offset = scrollOffset(this.offset, this.selected, rows, total);
  }

  reset(): void {
    this.selected = 0;
    this.offset = 0;
  }

  move(delta: number, total: number): void {
    this.selected = Math.max(
      0,
      Math.min(Math.max(0, total - 1), this.selected + delta),
    );
  }

  navigate(
    keys: KeybindingsManager,
    data: string,
    total: number,
    page: number,
    typing = false,
  ): boolean {
    const key = printableKey(data);
    if (typing && key !== undefined) {
      return false;
    }
    const step = Math.max(1, page);
    let delta: number;
    if (!typing && (key === 'g' || matchesKey(data, 'home'))) {
      delta = -total;
    } else if (!typing && (key === 'G' || matchesKey(data, 'end'))) {
      delta = total;
    } else if (keys.matches(data, 'tui.select.up')) {
      delta = -1;
    } else if (keys.matches(data, 'tui.select.down')) {
      delta = 1;
    } else if (keys.matches(data, 'tui.select.pageUp')) {
      delta = -step;
    } else if (keys.matches(data, 'tui.select.pageDown')) {
      delta = step;
    } else {
      return false;
    }
    this.move(delta, total);
    return true;
  }
}

export interface WrappedItem {
  label: string;
  description?: string;

  // A fixed glyph or cell run before the label, such as a status or source column.
  mark?: string;

  checked?: boolean;

  quiet?: boolean;

  // Clips each line to one row instead of wrapping it, for lists where a row is an item.
  truncate?: boolean;

  // Ranges to highlight in the label or description, as in a filter's matches.
  highlights?: {
    label?: ReadonlyArray<Range>;
    description?: ReadonlyArray<Range>;
  };
}

function placed(text: string, cells: number, truncate = false) {
  if (truncate) {
    return [{ row: fit(text, cells), from: 0 }];
  }
  let cursor = 0;
  return wrapTextWithAnsi(text, cells).map((row) => {
    const found = text.indexOf(row, cursor);
    const from = found < 0 ? cursor : found;
    cursor = from + row.length;
    return { row, from };
  });
}

function toMarks(
  ranges: ReadonlyArray<Range> | undefined,
): Array<Mark> | undefined {
  return ranges?.map(([start, end]) => ({ start, end, current: false }));
}

// Selection follows whole items; the offset is a physical rendered row.
export class WrappedList {
  private readonly cursor = new ListCursor();
  private starts: Array<number> = [];
  private rows = 1;
  private total = 0;
  private offset = 0;
  private follow = false;
  private renderedSelection = -1;
  private renderedOffset = 0;
  private renderedRows = 1;
  private renderedStarts: Array<number> = [];
  private renderedTotal = 0;

  get visible() {
    return (
      this.renderedSelection === this.selected &&
      (this.renderedStarts[this.selected] ?? Infinity) <
        this.renderedOffset + this.renderedRows &&
      (this.renderedStarts[this.selected + 1] ?? this.renderedTotal) >
        this.renderedOffset
    );
  }

  get selected() {
    return this.cursor.selected;
  }

  select(index: number): void {
    this.cursor.selected = index;
    this.follow = true;
  }

  revealSelected(): void {
    this.offset = this.starts[this.selected] ?? this.offset;
  }

  reset() {
    this.cursor.reset();
    this.offset = 0;
    this.starts = [];
    this.follow = false;
  }

  navigate(
    keys: KeybindingsManager,
    data: string,
    count: number,
    typing = false,
  ) {
    if (typing && printableKey(data) !== undefined) {
      return false;
    }
    if (
      keys.matches(data, 'tui.select.pageUp') ||
      keys.matches(data, 'tui.select.pageDown')
    ) {
      const direction = keys.matches(data, 'tui.select.pageUp') ? -1 : 1;
      this.offset = Math.max(
        0,
        Math.min(this.total - this.rows, this.offset + direction * this.rows),
      );
      const target = direction < 0 ? this.offset + this.rows - 1 : this.offset;
      this.cursor.selected = Math.max(
        0,
        this.starts.findLastIndex((row) => row <= target),
      );
      this.follow = false;
      return true;
    }
    if (
      !this.visible &&
      this.starts.length &&
      keys.matches(data, 'tui.select.down')
    ) {
      this.follow = true;
      return true;
    }
    if (!this.cursor.navigate(keys, data, count, 1, typing)) {
      return false;
    }
    this.follow = true;
    return true;
  }

  render(
    theme: Theme,
    width: number,
    items: ReadonlyArray<WrappedItem>,
    rows: number,
    intro: ReadonlyArray<string> = [],
  ) {
    const g = glyphs();
    const s = styles(theme);
    const wasVisible = this.visible;
    const lines = [...intro];
    this.rows = Math.max(1, rows);
    this.cursor.clamp(items.length, 1);
    const highlight = (text: string) =>
      theme.style(text, { fg: 'accent', bold: true });
    this.starts = items.map(
      (
        { label, description, checked, quiet, mark, highlights, truncate },
        index,
      ) => {
        const start = lines.length;
        const chosen = index === this.selected;
        const box =
          checked === undefined ? '' : `${checked ? g.box.on : g.box.off} `;
        const marker = chosen ? g.marker : ' '.repeat(visibleWidth(g.marker));
        const lead = `${marker} ${box}`;
        const prefix = `${lead}${mark ? `${mark} ` : ''}`;
        const gutter = visibleWidth(prefix) + 2 <= width ? prefix : '';
        const indent = ' '.repeat(visibleWidth(gutter));
        const cells = Math.max(1, width - visibleWidth(indent));
        // A description sits under the marker, not under the mark column.
        const under = gutter ? ' '.repeat(visibleWidth(lead)) : '';
        const describedCells = Math.max(1, width - visibleWidth(under));
        const paint = chosen
          ? s.accent
          : quiet
            ? s.meta
            : (text: string) => text;
        for (const [i, { row, from }] of placed(
          label,
          cells,
          truncate,
        ).entries()) {
          lines.push(
            paint(i ? indent : gutter) +
              markRow(
                theme,
                paint(row),
                row,
                from,
                toMarks(highlights?.label),
                highlight,
              ),
          );
        }
        if (description) {
          const tone = chosen ? s.accent : s.meta;
          for (const { row, from } of placed(
            description,
            describedCells,
            truncate,
          )) {
            lines.push(
              tone(under) +
                markRow(
                  theme,
                  tone(row),
                  row,
                  from,
                  toMarks(highlights?.description),
                  highlight,
                ),
            );
          }
        }
        return start;
      },
    );
    this.total = lines.length;
    const start = this.starts[this.selected] ?? 0;
    const end = this.starts[this.selected + 1] ?? this.total;
    if (this.follow || (wasVisible && !this.visible)) {
      if (start < this.offset) {
        this.offset = start;
      } else if (end > this.offset + this.rows) {
        this.offset = end - start > this.rows ? start : end - this.rows;
      }
    }
    this.follow = false;
    this.offset = Math.max(0, Math.min(this.offset, this.total - this.rows));
    this.renderedSelection = this.selected;
    this.renderedOffset = this.offset;
    this.renderedRows = this.rows;
    this.renderedStarts = [...this.starts];
    this.renderedTotal = this.total;
    return {
      lines: lines.slice(this.offset, this.offset + this.rows),
      scroll: { offset: this.offset, rows: this.rows, total: this.total },
    };
  }
}
