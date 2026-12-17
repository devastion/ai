import type { Theme } from '@earendil-works/pi-coding-agent';
import { matchesKey, visibleWidth } from '@earendil-works/pi-tui';
import type { KeybindingsManager } from '@earendil-works/pi-tui';

import { printableKey } from './key-hints.ts';
import { fit, pad } from './layout.ts';
import { scrollOffset } from './scroll.ts';
import { styles } from './style.ts';
import { glyphs } from './tokens.ts';

interface ListItem {
  label: string;
  description?: string;

  mark?: string;

  checked?: boolean;

  quiet?: boolean;
}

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

export interface ListOptions {
  items: ReadonlyArray<ListItem>;
  selected: number;
  offset: number;

  rows: number;

  stacked?: boolean;

  empty?: string;
}

const labelShare = 0.5;

export function listRows(
  theme: Theme,
  width: number,
  { items, selected, offset, rows, stacked = false, empty = '' }: ListOptions,
): Array<string> {
  const g = glyphs();
  const s = styles(theme);
  if (!items.length) {
    return empty ? [fit(s.meta(empty), width)] : [];
  }
  const shown = items.slice(offset, offset + Math.max(1, rows));
  const gutter = visibleWidth(g.marker) + 1;
  const prefixes = shown.map(({ checked, mark }) => ({
    box: checked === undefined ? '' : `${checked ? g.box.on : g.box.off} `,
    mark: mark ? `${mark} ` : '',
  }));

  const labelCells = Math.min(
    Math.max(
      0,
      ...shown.map(({ label, description }, index) =>
        description
          ? visibleWidth(
              (prefixes[index]?.box ?? '') +
                (prefixes[index]?.mark ?? '') +
                label,
            )
          : 0,
      ),
    ),
    Math.floor((width - gutter) * labelShare),
  );
  return shown.flatMap(({ label, description, quiet }, index) => {
    const chosen = offset + index === selected;
    const { box = '', mark = '' } = prefixes[index] ?? {};
    const paint = chosen ? s.accent : quiet ? s.meta : (text: string) => text;

    const head =
      paint(`${chosen ? g.marker : ' '.repeat(gutter - 1)} ${box}`) +
      mark +
      paint(label);
    if (!description) {
      return [fit(head, width)];
    }
    if (stacked) {
      return [
        fit(head, width),
        fit(' '.repeat(gutter) + s.meta(description), width),
      ];
    }
    const column = gutter + labelCells;
    return [fit(`${pad(head, column)}  ${s.meta(description)}`, width)];
  });
}
