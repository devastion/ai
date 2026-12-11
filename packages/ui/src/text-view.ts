import { Input } from '@earendil-works/pi-tui';
import { keyHints } from './display.ts';
import type { UiTheme } from './display.ts';
import type { View } from './panel.ts';

export interface TextViewOptions {
  theme: UiTheme;
  placeholder?: string | undefined;
  onDone(text: string | undefined): void;
}

export class TextView implements View {
  readonly #theme: UiTheme;
  readonly #input: Input;

  constructor(options: TextViewOptions) {
    this.#theme = options.theme;
    this.#input = new Input(
      options.placeholder === undefined
        ? {}
        : {
            placeholder: options.placeholder,
            placeholderStyle: (text) => options.theme.fg('dim', text),
          },
    );
    this.#input.onSubmit = (value) => {
      options.onDone(value);
    };
    this.#input.onEscape = () => {
      options.onDone(undefined);
    };
  }

  get focused(): boolean {
    return this.#input.focused;
  }

  set focused(value: boolean) {
    this.#input.focused = value;
  }

  get editing(): boolean {
    return true;
  }

  handleInput(data: string): void {
    this.#input.handleInput(data);
  }

  render(width: number): Array<string> {
    return this.#input.render(width);
  }

  hints(): string {
    return keyHints(this.#theme, [
      { binding: 'tui.input.submit', label: 'submit' },
      { binding: 'tui.select.cancel', label: 'cancel' },
    ]);
  }
}
