import type { Theme } from '@earendil-works/pi-coding-agent';
import type {
  Component,
  Focusable,
  KeybindingsManager,
  SelectItem,
} from '@earendil-works/pi-tui';

import { displayLabel } from './display-label.ts';
import { divider, frame, frameRows, innerWidth } from './frame.ts';
import { hintText, printableKey } from './key-hints.ts';
import { ListCursor, listRows } from './list.ts';
import { inputRow, textInput } from './text-input.ts';

export interface PickerOptions {
  title: string;
  items: ReadonlyArray<SelectItem>;
  keybindings: KeybindingsManager;
  theme: Theme;

  height: () => number;
  requestRender: () => void;
  done: (value: string | undefined) => void;
}

const headRows = 2;

const mostItems = 12;

export class Picker implements Component, Focusable {
  readonly capturesViewportInput = true;
  private readonly options: PickerOptions;
  private readonly input;
  private readonly cursor = new ListCursor();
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
    const needle = this.input.getValue().toLowerCase();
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
    this.cursor.clamp(items.length, this.page);
    const { selected, offset } = this.cursor;
    return frame(
      theme,
      width,
      [
        inputRow(this.input, inner),
        divider,
        ...listRows(theme, inner, {
          items,
          selected,
          offset,
          rows: this.page,
          empty: 'No matching items',
        }),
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
          rows: Math.min(this.page, items.length),
          offset,
          total: items.length,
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
    if (!typed && keybindings.matches(data, 'tui.select.confirm')) {
      const item = items[this.cursor.selected];
      if (item) {
        done(item.value);
      }
      return;
    }
    if (
      !this.cursor.navigate(keybindings, data, items.length, this.page, true)
    ) {
      const previous = this.input.getValue();
      this.input.handleInput(data);
      if (this.input.getValue() !== previous) {
        this.cursor.reset();
      }
    }
    requestRender();
  }
}
