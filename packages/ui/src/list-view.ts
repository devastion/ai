// A numbered list to pick one item from, or to check several; an optional last "other" row opens a text field in
// place for the user's own answer.
import { Input } from '@earendil-works/pi-tui';
import type { KeybindingsManager } from '@earendil-works/pi-tui';
import { keyHints } from './display.ts';
import type { KeyHint, UiTheme } from './display.ts';
import { digit, navigate, typed } from './keys.ts';
import type { View } from './panel.ts';

/** Rows shown at once; the window follows the cursor. */
const VISIBLE_ROWS = 10;

export interface ListItem {
  label: string;
  description?: string | undefined;
}

/** The picked rows by index, in list order, and the user's own answer if they wrote one. */
export interface ListResult {
  indices: Array<number>;
  other?: string;
}

export interface ListViewOptions {
  items: ReadonlyArray<ListItem>;
  multiple: boolean;
  other?: { label: string; prompt: string } | undefined;
  theme: UiTheme;
  keybindings: KeybindingsManager;
  /** Called once with the result, or undefined when the user cancels. */
  onDone(result: ListResult | undefined): void;
}

export class ListView implements View {
  readonly #options: ListViewOptions;
  readonly #checked = new Set<number>();
  #cursor = 0;
  #other: string | undefined;
  #input: Input | undefined;
  #focused = false;

  constructor(options: ListViewOptions) {
    this.#options = options;
  }

  get focused(): boolean {
    return this.#focused;
  }

  set focused(value: boolean) {
    this.#focused = value;
    if (this.#input !== undefined) {
      this.#input.focused = value;
    }
  }

  /** Whether the text field for the user's own answer has the keys. */
  get editing(): boolean {
    return this.#input !== undefined;
  }

  get #rowCount(): number {
    return this.#options.items.length + (this.#options.other ? 1 : 0);
  }

  #isOther(row: number): boolean {
    return (
      this.#options.other !== undefined && row === this.#options.items.length
    );
  }

  handleInput(data: string): void {
    if (this.#input !== undefined) {
      this.#input.handleInput(data);
      return;
    }
    const { keybindings, multiple } = this.#options;
    const moved = navigate(
      keybindings,
      data,
      this.#cursor,
      this.#rowCount,
      VISIBLE_ROWS,
    );
    if (moved !== undefined) {
      this.#cursor = moved;
      return;
    }
    const row = digit(data);
    if (row !== undefined) {
      if (row < this.#rowCount) {
        this.#cursor = row;
        this.#activate(row);
      }
      return;
    }
    if (multiple && typed(data) === ' ') {
      this.#activate(this.#cursor);
    } else if (keybindings.matches(data, 'tui.select.confirm')) {
      if (
        !multiple ||
        (this.#isOther(this.#cursor) && this.#other === undefined)
      ) {
        this.#activate(this.#cursor);
      } else {
        this.#submit();
      }
    } else if (keybindings.matches(data, 'tui.select.cancel')) {
      this.#options.onDone(undefined);
    }
  }

  /** Picks the row (one-choice list) or toggles it (several); the other row opens its text field. */
  #activate(row: number): void {
    if (this.#isOther(row)) {
      if (this.#options.multiple && this.#other !== undefined) {
        this.#other = undefined;
      } else {
        this.#openInput();
      }
    } else if (!this.#options.multiple) {
      this.#options.onDone({ indices: [row] });
    } else if (!this.#checked.delete(row)) {
      this.#checked.add(row);
    }
  }

  #submit(): void {
    const indices = [...this.#checked].toSorted((a, b) => a - b);
    this.#options.onDone(
      this.#other === undefined ? { indices } : { indices, other: this.#other },
    );
  }

  #openInput(): void {
    const input = new Input();
    input.focused = this.#focused;
    input.setValue(this.#other ?? '');
    input.onSubmit = (value) => {
      this.#input = undefined;
      const text = value.trim();
      if (this.#options.multiple) {
        this.#other = text === '' ? undefined : text;
      } else if (text !== '') {
        this.#options.onDone({ indices: [], other: text });
      }
    };
    input.onEscape = () => {
      this.#input = undefined;
    };
    this.#input = input;
  }

  render(width: number): Array<string> {
    const { items, multiple, other, theme } = this.#options;
    const count = this.#rowCount;
    const start = Math.max(
      0,
      Math.min(
        this.#cursor - Math.floor(VISIBLE_ROWS / 2),
        count - VISIBLE_ROWS,
      ),
    );
    const end = Math.min(start + VISIBLE_ROWS, count);
    const lines: Array<string> = [];
    for (let row = start; row < end; row++) {
      const selected = row === this.#cursor;
      const item = items[row];
      const label = item?.label ?? other?.label ?? '';
      const checked = item ? this.#checked.has(row) : this.#other !== undefined;
      const parts = [
        selected ? theme.fg('accent', '→ ') : '  ',
        theme.fg('dim', row < 9 ? `${row + 1}. ` : '   '),
        multiple
          ? checked
            ? theme.fg('success', '[x] ')
            : theme.fg('muted', '[ ] ')
          : '',
        theme.fg(selected ? 'accent' : 'text', label),
      ];
      const note = item ? item.description : this.#other;
      if (note !== undefined && note !== '') {
        parts.push(theme.fg('muted', `  ${note}`));
      }
      lines.push(parts.join(''));
    }
    if (count > VISIBLE_ROWS) {
      lines.push(theme.fg('dim', `  (${this.#cursor + 1}/${count})`));
    }
    if (this.#input !== undefined) {
      lines.push(
        '',
        theme.fg('muted', other?.prompt ?? ''),
        ...this.#input.render(width),
      );
    }
    return lines;
  }

  hints(): string {
    const { multiple, theme } = this.#options;
    const hints: Array<KeyHint> = this.editing
      ? [
          { binding: 'tui.input.submit', label: 'submit' },
          { binding: 'tui.select.cancel', label: 'back' },
        ]
      : [
          { keys: '↑↓/j/k', label: 'move' },
          { keys: '1-9', label: multiple ? 'toggle' : 'pick' },
          ...(multiple ? [{ keys: 'space', label: 'toggle' }] : []),
          {
            binding: 'tui.select.confirm',
            label: multiple ? 'done' : 'select',
          },
          { binding: 'tui.select.cancel', label: 'cancel' },
        ];
    return keyHints(theme, hints);
  }
}
