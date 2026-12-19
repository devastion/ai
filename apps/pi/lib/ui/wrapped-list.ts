import type { Theme } from '@earendil-works/pi-coding-agent';
import { visibleWidth, wrapTextWithAnsi } from '@earendil-works/pi-tui';
import type { KeybindingsManager } from '@earendil-works/pi-tui';

import { printableKey } from './key-hints.ts';
import { ListCursor } from './list.ts';
import { styles } from './style.ts';
import { glyphs } from './tokens.ts';

type Range = readonly [start: number, end: number];

interface Item {
  label: string;
  description?: string;
  checked?: boolean;
  quiet?: boolean;
  marks?: {
    label?: ReadonlyArray<Range>;
    description?: ReadonlyArray<Range>;
  };
}

function placed(text: string, cells: number) {
  let cursor = 0;
  return wrapTextWithAnsi(text, cells).map((row) => {
    const found = text.indexOf(row, cursor);
    const from = found < 0 ? cursor : found;
    cursor = from + row.length;
    return { row, from };
  });
}

// Marked and plain segments are painted side by side, so a highlight never ends the row's colour.
function painted(
  row: string,
  from: number,
  paint: (text: string) => string,
  ranges: ReadonlyArray<Range> | undefined,
  mark: (text: string) => string,
): string {
  if (!ranges?.length) {
    return paint(row);
  }
  let out = '';
  let at = 0;
  for (const [start, end] of ranges) {
    const a = Math.max(start - from, at);
    const b = Math.min(end - from, row.length);
    if (b <= a) {
      continue;
    }
    out += paint(row.slice(at, a)) + mark(row.slice(a, b));
    at = b;
  }
  return out + paint(row.slice(at));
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
    items: ReadonlyArray<Item>,
    rows: number,
    intro: ReadonlyArray<string> = [],
  ) {
    const g = glyphs();
    const s = styles(theme);
    const wasVisible = this.visible;
    const lines = [...intro];
    this.rows = Math.max(1, rows);
    this.cursor.clamp(items.length, 1);
    this.starts = items.map(
      ({ label, description, checked, quiet, marks }, index) => {
        const start = lines.length;
        const chosen = index === this.selected;
        const box =
          checked === undefined ? '' : `${checked ? g.box.on : g.box.off} `;
        const marker = chosen ? g.marker : ' '.repeat(visibleWidth(g.marker));
        const prefix = `${marker} ${box}`;
        const gutter = visibleWidth(prefix) + 2 <= width ? prefix : '';
        const indent = ' '.repeat(visibleWidth(gutter));
        const cells = Math.max(1, width - visibleWidth(indent));
        const paint = chosen
          ? s.accent
          : quiet
            ? s.meta
            : (text: string) => text;
        const highlight = (text: string) =>
          theme.style(text, { fg: 'accent', bold: true });
        if (marks) {
          for (const [i, { row, from }] of placed(label, cells).entries()) {
            lines.push(
              paint(i ? indent : gutter) +
                painted(row, from, paint, marks.label, highlight),
            );
          }
        } else {
          for (const [i, line] of wrapTextWithAnsi(label, cells).entries()) {
            lines.push(paint((i ? indent : gutter) + line));
          }
        }
        if (description) {
          const tone = chosen ? s.accent : s.meta;
          if (marks) {
            for (const { row, from } of placed(description, cells)) {
              lines.push(
                tone(indent) +
                  painted(row, from, tone, marks.description, highlight),
              );
            }
          } else {
            for (const line of wrapTextWithAnsi(description, cells)) {
              lines.push(tone(indent + line));
            }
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
