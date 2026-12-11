import { Input, wrapTextWithAnsi } from '@earendil-works/pi-tui';
import type { KeybindingsManager } from '@earendil-works/pi-tui';
import { keyHints } from './display.ts';
import type { UiTheme } from './display.ts';
import type { View } from './panel.ts';

const TRANSCRIPT_LINES = 12;

export interface ChatTurn {
  question: string;
  answer: string;
}

export interface ChatReply {
  append(delta: string): void;
  finish(error?: string): void;
}

interface Turn {
  question: string;
  answer: string;
  error?: string | undefined;
}

export interface ChatPaneOptions {
  turns: ReadonlyArray<ChatTurn>;
  ask: (question: string, reply: ChatReply, signal: AbortSignal) => void;
  initialQuestion: string | undefined;
  signal: AbortSignal | undefined;
  theme: UiTheme;
  keybindings: KeybindingsManager;
  requestRender(): void;
  close(): void;
}

function wrap(text: string, width: number): Array<string> {
  return text.split('\n').flatMap((line) => wrapTextWithAnsi(line, width));
}

export class ChatPane implements View {
  readonly #options: ChatPaneOptions;
  readonly #turns: Array<Turn>;
  readonly #input = new Input();
  #reply: AbortController | undefined;
  #offset = 0;
  #focused = false;

  constructor(options: ChatPaneOptions) {
    this.#options = options;
    this.#turns = options.turns.map((turn) => ({ ...turn }));
    this.#input.onSubmit = (value) => {
      this.#submit(value);
    };
    this.#input.onEscape = () => {
      this.#escape();
    };
    options.signal?.addEventListener(
      'abort',
      () => {
        this.#reply?.abort();
      },
      { once: true },
    );
    if (options.initialQuestion !== undefined) {
      this.#submit(options.initialQuestion);
    }
  }

  get focused(): boolean {
    return this.#focused;
  }

  set focused(value: boolean) {
    this.#focused = value;
    this.#input.focused = value;
  }

  #submit(text: string): void {
    const question = text.trim();
    if (question === '' || this.#reply !== undefined) {
      return;
    }
    this.#input.setValue('');
    this.#offset = 0;
    const turn: Turn = { question, answer: '' };
    this.#turns.push(turn);
    const reply = new AbortController();
    this.#reply = reply;
    this.#options.ask(
      question,
      {
        append: (delta) => {
          turn.answer += delta;
          this.#options.requestRender();
        },
        finish: (error) => {
          turn.error = error;
          if (this.#reply === reply) {
            this.#reply = undefined;
          }
          this.#options.requestRender();
        },
      },
      reply.signal,
    );
  }

  #escape(): void {
    if (this.#reply === undefined) {
      this.#options.close();
    } else {
      this.#reply.abort();
    }
  }

  handleInput(data: string): void {
    const { keybindings } = this.#options;
    if (keybindings.matches(data, 'tui.select.pageUp')) {
      this.#offset += TRANSCRIPT_LINES;
    } else if (keybindings.matches(data, 'tui.select.pageDown')) {
      this.#offset = Math.max(0, this.#offset - TRANSCRIPT_LINES);
    } else {
      this.#input.handleInput(data);
    }
  }

  #transcript(width: number): Array<string> {
    const { theme } = this.#options;
    return this.#turns.flatMap((turn, index) => {
      const error =
        turn.error === undefined
          ? []
          : wrap(`Error: ${turn.error}`, width).map((line) =>
              theme.fg('error', line),
            );
      return [
        ...(index === 0 ? [] : ['']),
        ...wrap(`> ${turn.question}`, width).map((line) =>
          theme.fg('accent', line),
        ),
        ...(turn.answer === ''
          ? []
          : wrap(turn.answer, width).map((line) => theme.fg('text', line))),
        ...error,
      ];
    });
  }

  render(width: number): Array<string> {
    const lines = this.#transcript(width);
    this.#offset = Math.min(
      this.#offset,
      Math.max(0, lines.length - TRANSCRIPT_LINES),
    );
    const end = lines.length - this.#offset;
    return [
      ...lines.slice(Math.max(0, end - TRANSCRIPT_LINES), end),
      '',
      ...this.#input.render(width),
    ];
  }

  hints(): string {
    const { theme } = this.#options;
    if (this.#reply !== undefined) {
      return `${theme.fg('muted', 'reply running')}  ${keyHints(theme, [{ binding: 'tui.select.cancel', label: 'stop' }])}`;
    }
    return keyHints(theme, [
      { binding: 'tui.input.submit', label: 'ask' },
      { keys: 'pgup/pgdn', label: 'scroll' },
      { binding: 'tui.select.cancel', label: 'close' },
    ]);
  }
}
