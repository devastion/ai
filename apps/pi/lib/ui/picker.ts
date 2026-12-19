import type { Theme } from '@earendil-works/pi-coding-agent';
import { fuzzyFilter } from '@earendil-works/pi-tui';
import type {
  Component,
  Focusable,
  KeybindingsManager,
  SelectItem,
} from '@earendil-works/pi-tui';

import { displayLabel } from './display-label.ts';
import { divider, frame, frameRows, innerWidth } from './frame.ts';
import { hintText, printableKey } from './key-hints.ts';
import { styles } from './style.ts';
import { inputRow, textInput } from './text-input.ts';
import { WrappedList } from './wrapped-list.ts';

export interface PickerOptions {
  title: string;
  items: ReadonlyArray<SelectItem>;
  keybindings: KeybindingsManager;
  theme: Theme;

  height: () => number;
  requestRender: () => void;
  done: (value: string | undefined) => void;

  match?: 'substring' | 'fuzzy';
}

const headRows = 2;

const mostItems = 12;

// pi-tui's fuzzy match hides its positions, so highlights take the exact substring or the in-order characters.
function matchRanges(
  query: string,
  text: string,
): Array<[start: number, end: number]> {
  const lower = text.toLowerCase();
  const ranges: Array<readonly [number, number]> = [];
  for (const token of query
    .toLowerCase()
    .trim()
    .split(/[\s/]+/u)
    .filter(Boolean)) {
    const at = lower.indexOf(token);
    if (at >= 0) {
      ranges.push([at, at + token.length]);
      continue;
    }
    const found: Array<readonly [number, number]> = [];
    let from = 0;
    for (const char of token) {
      const index = lower.indexOf(char, from);
      if (index < 0) {
        found.length = 0;
        break;
      }
      found.push([index, index + char.length]);
      from = index + char.length;
    }
    ranges.push(...found);
  }
  const merged: Array<[start: number, end: number]> = [];
  for (const [start, end] of ranges.toSorted((a, b) => a[0] - b[0])) {
    const last = merged.at(-1);
    if (last && start <= last[1]) {
      last[1] = Math.max(last[1], end);
    } else {
      merged.push([start, end]);
    }
  }
  return merged;
}

export class Picker implements Component, Focusable {
  readonly capturesViewportInput = true;
  private readonly options: PickerOptions;
  private readonly input;
  private readonly list = new WrappedList();
  private readonly items: ReadonlyArray<SelectItem>;
  private page = 1;

  constructor(options: PickerOptions) {
    this.options = options;
    this.input = textInput(options.theme, 'Filter');

    this.items = options.items.map(({ value, label, description }) => ({
      value,
      label: displayLabel(label),
      ...(description ? { description: displayLabel(description) } : null),
    }));
  }

  get focused(): boolean {
    return this.input.focused;
  }

  set focused(focused: boolean) {
    this.input.focused = focused;
  }

  invalidate(): void {
    this.input.invalidate();
  }

  private matches(): ReadonlyArray<SelectItem> {
    const query = this.input.getValue();
    if (this.options.match === 'fuzzy') {
      return fuzzyFilter([...this.items], query, (item) =>
        [item.label, item.description ?? '', item.value].join(' '),
      );
    }
    const needle = query.toLowerCase();
    return this.items.filter(
      ({ label, value }) =>
        label.toLowerCase().includes(needle) ||
        value.toLowerCase().includes(needle),
    );
  }

  render(width: number): ReadonlyArray<string> {
    const { theme, keybindings, title, height } = this.options;
    const inner = innerWidth(width);
    const items = this.matches();
    this.page = Math.max(
      1,
      Math.min(mostItems, Math.floor(height()) - frameRows - headRows),
    );
    const selected = this.list.selected;
    const result = this.list.render(
      theme,
      inner,
      items.map(({ label, description }) => {
        const query = this.input.getValue();
        return {
          label,
          description,
          ...(this.options.match === 'fuzzy' && query.trim()
            ? {
                marks: {
                  label: matchRanges(query, label),
                  description: description
                    ? matchRanges(query, description)
                    : [],
                },
              }
            : null),
        };
      }),
      this.page,
    );
    return frame(
      theme,
      width,
      [
        inputRow(this.input, inner),
        divider,
        ...(items.length
          ? result.lines
          : [styles(theme).meta('No matching items.')]),
      ],
      {
        title: displayLabel(title),
        badge: items.length ? `${selected + 1} / ${items.length}` : '',
        footer: (room) =>
          hintText(
            keybindings,
            [
              { binding: ['tui.select.up', 'tui.select.down'], action: 'move' },
              {
                binding: ['tui.select.pageUp', 'tui.select.pageDown'],
                action: 'page',
              },
              { binding: 'tui.select.confirm', action: 'select', priority: 2 },
              { binding: 'tui.select.cancel', action: 'cancel', priority: 2 },
            ],
            room,
            theme,
          ),
        scroll: {
          first: headRows,
          ...(items.length ? result.scroll : { rows: 0, offset: 0, total: 0 }),
        },
      },
    );
  }

  handleInput(data: string): void {
    const { keybindings, requestRender, done } = this.options;
    const items = this.matches();

    const typed = printableKey(data) !== undefined;
    if (!typed && keybindings.matches(data, 'tui.select.cancel')) {
      done(undefined);
      return;
    }
    if (
      !typed &&
      keybindings.matches(data, 'tui.select.confirm') &&
      !this.list.visible
    ) {
      this.list.revealSelected();
      requestRender();
      return;
    }
    if (!typed && keybindings.matches(data, 'tui.select.confirm')) {
      const item = items[this.list.selected];
      if (item) {
        done(item.value);
      }
      return;
    }
    if (!this.list.navigate(keybindings, data, items.length, true)) {
      const previous = this.input.getValue();
      this.input.handleInput(data);
      if (this.input.getValue() !== previous) {
        this.list.reset();
      }
    }
    requestRender();
  }
}
