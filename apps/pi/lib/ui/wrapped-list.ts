import type { Theme } from '@earendil-works/pi-coding-agent';
import { visibleWidth, wrapTextWithAnsi } from '@earendil-works/pi-tui';
import type { KeybindingsManager } from '@earendil-works/pi-tui';

import { printableKey } from './key-hints.ts';
import { ListCursor } from './list.ts';
import { styles } from './style.ts';
import { glyphs } from './tokens.ts';

interface Item {
  label: string;
  description?: string;
  checked?: boolean;
  quiet?: boolean;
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

  get visible() {
    return (
      this.renderedSelection === this.selected &&
      (this.renderedStarts[this.selected] ?? Infinity) <
        this.renderedOffset + this.renderedRows &&
      (this.renderedStarts[this.selected + 1] ?? 0) > this.renderedOffset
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
    this.starts = items.map(({ label, description, checked, quiet }, index) => {
      const start = lines.length;
      const chosen = index === this.selected;
      const box =
        checked === undefined ? '' : `${checked ? g.box.on : g.box.off} `;
      const marker = chosen ? g.marker : ' '.repeat(visibleWidth(g.marker));
      const prefix = `${marker} ${box}`;
      const gutter = visibleWidth(prefix) + 2 <= width ? prefix : '';
      const indent = ' '.repeat(visibleWidth(gutter));
      const cells = Math.max(1, width - visibleWidth(indent));
      const paint = chosen ? s.accent : quiet ? s.meta : (text: string) => text;
      for (const [i, line] of wrapTextWithAnsi(label, cells).entries()) {
        lines.push(paint((i ? indent : gutter) + line));
      }
      if (description) {
        for (const line of wrapTextWithAnsi(description, cells)) {
          lines.push((chosen ? s.accent : s.meta)(indent + line));
        }
      }
      return start;
    });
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
    return {
      lines: lines.slice(this.offset, this.offset + this.rows),
      scroll: { offset: this.offset, rows: this.rows, total: this.total },
    };
  }
}
