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
import type { KeyHint } from './key-hints.ts';
import { matchRanges } from './search.ts';
import { styles } from './style.ts';
import { inputRow, textInput } from './text-input.ts';
import { WrappedList } from './wrapped-list.ts';

// Kept by the caller across openings, so a browser can come back to the same filter and row.
export interface PickerMemory {
  query: string;
  selected: number;
}

export interface PickerOptions {
  title: string;
  items: ReadonlyArray<SelectItem>;
  keybindings: KeybindingsManager;
  theme: Theme;

  height: () => number;
  requestRender: () => void;
  done: (value: string | undefined) => void;

  match?: 'substring' | 'fuzzy';
  memory?: PickerMemory;
}

const headRows = 2;

const mostRows = 12;

export class Picker implements Component, Focusable {
  readonly capturesViewportInput = true;
  private readonly options: PickerOptions;
  private readonly input;
  private readonly list = new WrappedList();
  private readonly items: ReadonlyArray<SelectItem>;

  constructor(options: PickerOptions) {
    this.options = options;
    this.input = textInput(options.theme, 'Filter');
    if (options.memory) {
      this.input.setValue(options.memory.query);
      this.list.select(options.memory.selected);
    }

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

  private finish(value: string | undefined): void {
    const { memory, done } = this.options;
    if (memory) {
      memory.query = this.input.getValue();
      memory.selected = this.list.selected;
    }
    done(value);
  }

  render(width: number): ReadonlyArray<string> {
    const { theme, keybindings, title, height } = this.options;
    const inner = innerWidth(width);
    const items = this.matches();
    const page = Math.max(
      1,
      Math.min(mostRows, Math.floor(height()) - frameRows - headRows),
    );
    const query = this.input.getValue();
    const listed = this.list.render(
      theme,
      inner,
      items.map(({ label, description }) => ({
        label,
        description,
        ...(this.options.match === 'fuzzy' && query.trim()
          ? {
              highlights: {
                label: matchRanges(query, label),
                description: description ? matchRanges(query, description) : [],
              },
            }
          : null),
      })),
      page,
    );
    const hints: ReadonlyArray<KeyHint> = [
      { binding: ['tui.select.up', 'tui.select.down'], action: 'move' },
      {
        binding: ['tui.select.pageUp', 'tui.select.pageDown'],
        action: 'page',
      },
      ...(items.length
        ? [
            {
              binding: 'tui.select.confirm',
              action: 'select',
              priority: 2,
            } as const,
          ]
        : []),
      { binding: 'tui.select.cancel', action: 'cancel', priority: 2 },
    ];
    return frame(
      theme,
      width,
      [
        inputRow(this.input, inner),
        divider,
        ...(items.length
          ? listed.lines
          : [styles(theme).meta('No matching items.')]),
      ],
      {
        title: displayLabel(title),
        badge: items.length
          ? `${this.list.selected + 1} / ${items.length}`
          : '',
        footer: (room) => hintText(keybindings, hints, room, theme),
        scroll: {
          first: headRows,
          ...(items.length ? listed.scroll : { rows: 0, offset: 0, total: 0 }),
        },
      },
    );
  }

  handleInput(data: string): void {
    const { keybindings, requestRender } = this.options;
    const items = this.matches();

    const typed = printableKey(data) !== undefined;
    if (!typed && keybindings.matches(data, 'tui.select.cancel')) {
      this.finish(undefined);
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
        this.finish(item.value);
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
