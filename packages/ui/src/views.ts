import { wrapTextWithAnsi } from '@earendil-works/pi-tui';
import type { KeybindingsManager } from '@earendil-works/pi-tui';
import type { ExtensionContext } from '@earendil-works/pi-coding-agent';
import { keyHints } from './display.ts';
import type { UiTheme } from './display.ts';
import { navigate, typed } from './keys.ts';
import { ChatPane } from './chat-view.ts';
import type { ChatReply, ChatTurn } from './chat-view.ts';
import { DialogComponent, Panel } from './panel.ts';
import type { View } from './panel.ts';
import { show } from './show.ts';

export type { ChatReply, ChatTurn } from './chat-view.ts';

const VISIBLE_LINES = 20;
const NOTIFY_LINES = 20;

export interface ChatViewOptions {
  title: string;
  turns: ReadonlyArray<ChatTurn>;
  ask: (question: string, reply: ChatReply, signal: AbortSignal) => void;
  initialQuestion?: string | undefined;
  signal?: AbortSignal | undefined;
}

export interface ScrollViewOptions {
  title: string;
  text: string;
  signal?: AbortSignal | undefined;
}

class ScrollPane implements View {
  focused = false;
  readonly #text: string;
  readonly #theme: UiTheme;
  readonly #keybindings: KeybindingsManager;
  readonly #close: () => void;
  #top = 0;
  #lineCount = 0;

  constructor(
    text: string,
    theme: UiTheme,
    keybindings: KeybindingsManager,
    close: () => void,
  ) {
    this.#text = text;
    this.#theme = theme;
    this.#keybindings = keybindings;
    this.#close = close;
  }

  handleInput(data: string): void {
    const last = Math.max(0, this.#lineCount - VISIBLE_LINES);
    const moved = navigate(
      this.#keybindings,
      data,
      this.#top,
      last + 1,
      VISIBLE_LINES,
    );
    if (moved !== undefined) {
      this.#top = moved;
    } else if (
      typed(data) === 'q' ||
      this.#keybindings.matches(data, 'tui.select.confirm') ||
      this.#keybindings.matches(data, 'tui.select.cancel')
    ) {
      this.#close();
    }
  }

  render(width: number): Array<string> {
    const lines = this.#text
      .split('\n')
      .flatMap((line) => wrapTextWithAnsi(line, width));
    this.#lineCount = lines.length;
    this.#top = Math.min(this.#top, Math.max(0, lines.length - VISIBLE_LINES));
    const shown = lines.slice(this.#top, this.#top + VISIBLE_LINES);
    if (lines.length > VISIBLE_LINES) {
      shown.push(
        this.#theme.fg(
          'dim',
          `lines ${this.#top + 1}-${this.#top + shown.length} of ${lines.length}`,
        ),
      );
    }
    return shown;
  }

  hints(): string {
    return keyHints(this.#theme, [
      { keys: '↑↓/j/k', label: 'scroll' },
      { keys: 'g/G', label: 'top/bottom' },
      { keys: 'q', label: 'close' },
    ]);
  }
}

export async function scrollView(
  ctx: Pick<ExtensionContext, 'ui'>,
  options: ScrollViewOptions,
): Promise<void> {
  const shown = await show<true>(
    ctx.ui,
    { signal: options.signal },
    (tui, theme, keybindings, finish) =>
      new DialogComponent(
        new Panel(theme, options.title),
        new ScrollPane(options.text, theme, keybindings, () => {
          finish(true);
        }),
        () => {
          tui.requestRender();
        },
      ),
  );
  if (shown === undefined) {
    const lines = options.text.split('\n');
    const kept = lines.slice(0, NOTIFY_LINES);
    if (lines.length > NOTIFY_LINES) {
      kept.push(`… ${lines.length - NOTIFY_LINES} more lines`);
    }
    ctx.ui.notify(`${options.title}\n${kept.join('\n')}`, 'info');
  }
}

export async function chatView(
  ctx: Pick<ExtensionContext, 'ui'>,
  options: ChatViewOptions,
): Promise<boolean> {
  const shown = await show<true>(
    ctx.ui,
    { signal: options.signal, overlay: true },
    (tui, theme, keybindings, finish) =>
      new DialogComponent(
        new Panel(theme, options.title),
        new ChatPane({
          turns: options.turns,
          ask: options.ask,
          initialQuestion: options.initialQuestion,
          signal: options.signal,
          theme,
          keybindings,
          requestRender: () => {
            tui.requestRender();
          },
          close: () => {
            finish(true);
          },
        }),
        () => {
          tui.requestRender();
        },
      ),
  );
  return shown !== undefined;
}
