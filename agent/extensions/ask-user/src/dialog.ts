import type {
  ExtensionUIContext,
  KeybindingsManager,
  Theme,
} from '@earendil-works/pi-coding-agent';
import { matchesKey, visibleWidth } from '@earendil-works/pi-tui';
import type { Component, TUI } from '@earendil-works/pi-tui';

import { view } from './layout.ts';
import type { Styles } from './layout.ts';
import { createState, isEditing, reduce, toAnswers } from './state.ts';
import type { DialogState, Key, KeyName } from './state.ts';
import type { Collected, Question } from './types.ts';

export type DialogOptions = {
  readonly signal: AbortSignal | undefined;
  /** 0 disables. */
  readonly timeoutMs: number;
  readonly context: string | undefined;
};

type Disposable = Component & { dispose: () => void };

// Left and right border plus one space of padding on each side.
const CONTENT_PADDING = 4;
const MIN_INNER = 1;
const CORNERS = 2;
const OVERLAY_WIDTH = '80%';
const OVERLAY_MIN_WIDTH = 40;

const NAVIGATION: ReadonlyArray<readonly [Parameters<KeybindingsManager['matches']>[1], KeyName]> =
  [
    ['tui.select.up', 'up'],
    ['tui.select.down', 'down'],
    ['tui.editor.cursorLeft', 'left'],
    ['tui.editor.cursorRight', 'right'],
    ['tui.input.tab', 'tab'],
  ];

// Vim-style aliases for the arrows. They apply outside the text input, where printable keys are free.
const VIM_NAVIGATION: ReadonlyMap<string, KeyName> = new Map([
  ['k', 'up'],
  ['j', 'down'],
  ['h', 'left'],
  ['l', 'right'],
]);

function stylesFor(theme: Theme): Styles {
  return {
    accent: (text) => theme.fg('accent', text),
    dim: (text) => theme.fg('muted', text),
    ok: (text) => theme.fg('success', text),
  };
}

/** Rounded box around the content. Each line is padded to the inner width by visible width. */
function frame(lines: readonly string[], width: number, paint: (text: string) => string): string[] {
  const inner = Math.max(width - CONTENT_PADDING, MIN_INNER);
  const edge = '─'.repeat(inner + CONTENT_PADDING - CORNERS);
  const side = paint('│');
  const body = lines.map((line) => {
    const pad = ' '.repeat(Math.max(inner - visibleWidth(line), 0));
    return `${side} ${line}${pad} ${side}`;
  });
  return [paint(`╭${edge}╮`), ...body, paint(`╰${edge}╯`)];
}

function isPrintable(data: string): boolean {
  return data !== '' && !/\p{Cc}/u.test(data);
}

function editingKey(data: string): Key | undefined {
  if (matchesKey(data, 'backspace')) {
    return { kind: 'backspace' };
  }
  return isPrintable(data) ? { kind: 'char', text: data } : undefined;
}

/**
 * Resolved VERIFY: pi defines no keybinding id for space or shift+tab, so those two use
 * `matchesKey`; everything else goes through the user's keybindings.
 */
function navigationKey(data: string, keybindings: KeybindingsManager): Key | undefined {
  if (matchesKey(data, 'space')) {
    return { kind: 'space' };
  }
  if (matchesKey(data, 'shift+tab')) {
    return { kind: 'shift-tab' };
  }
  const hit = NAVIGATION.find(([id]) => keybindings.matches(data, id));
  if (hit !== undefined) {
    return { kind: hit[1] };
  }
  const vim = VIM_NAVIGATION.get(data);
  return vim === undefined ? undefined : { kind: vim };
}

function toKey(data: string, keybindings: KeybindingsManager, editing: boolean): Key | undefined {
  if (keybindings.matches(data, 'tui.select.confirm')) {
    return { kind: 'enter' };
  }
  if (keybindings.matches(data, 'tui.select.cancel')) {
    return { kind: 'escape' };
  }
  return editing ? editingKey(data) : navigationKey(data, keybindings);
}

function finished(state: DialogState): Collected | undefined {
  if (state.outcome === 'cancelled') {
    return { status: 'cancelled' };
  }
  return state.outcome === 'submitted'
    ? { status: 'answered', answers: toAnswers(state) }
    : undefined;
}

/**
 * `custom()` has no signal or timeout option, so the abort signal and the timer are wired by
 * hand. `finish` settles once; `release` always clears the timer and the listener.
 */
class Session {
  private settled = false;
  private readonly timer: ReturnType<typeof setTimeout> | undefined;
  private readonly done: (result: Collected) => void;
  private readonly signal: AbortSignal | undefined;
  private readonly onAbort = (): void => {
    this.finish({ status: 'cancelled' });
  };

  public constructor(done: (result: Collected) => void, options: DialogOptions) {
    this.done = done;
    this.signal = options.signal;
    this.signal?.addEventListener('abort', this.onAbort, { once: true });
    if (options.timeoutMs > 0) {
      this.timer = setTimeout(() => {
        this.finish({ status: 'timeout' });
      }, options.timeoutMs);
    }
  }

  public finish(result: Collected): void {
    if (this.settled) {
      return;
    }
    this.settled = true;
    this.release();
    this.done(result);
  }

  public release(): void {
    clearTimeout(this.timer);
    this.signal?.removeEventListener('abort', this.onAbort);
  }
}

type Parts = {
  readonly questions: readonly Question[];
  readonly options: DialogOptions;
  readonly tui: TUI;
  readonly theme: Theme;
  readonly keybindings: KeybindingsManager;
  readonly session: Session;
};

function createComponent(parts: Parts): Disposable {
  let state = createState(parts.questions, parts.options.context);
  const styles = stylesFor(parts.theme);
  function paint(text: string): string {
    return parts.theme.fg('borderAccent', text);
  }
  return {
    render: (width) =>
      frame(view(state, Math.max(width - CONTENT_PADDING, MIN_INNER), styles), width, paint),
    handleInput: (data) => {
      const key = toKey(data, parts.keybindings, isEditing(state));
      if (key === undefined) {
        return;
      }
      state = reduce(state, key);
      const result = finished(state);
      if (result === undefined) {
        parts.tui.requestRender();
      } else {
        parts.session.finish(result);
      }
    },
    invalidate: () => {
      /* stateless: render always reads the current state */
    },
    dispose: () => {
      parts.session.release();
    },
  };
}

/** Shows the questions in an overlay and resolves with the answers, a cancel or a timeout. */
export async function askDialog(
  ui: ExtensionUIContext,
  questions: readonly Question[],
  options: DialogOptions,
): Promise<Collected> {
  if (options.signal?.aborted === true) {
    return { status: 'cancelled' };
  }
  const collected = await ui.custom<Collected>(
    (tui, theme, keybindings, done) => {
      const session = new Session(done, options);
      return createComponent({ questions, options, tui, theme, keybindings, session });
    },
    {
      overlay: true,
      overlayOptions: { anchor: 'center', width: OVERLAY_WIDTH, minWidth: OVERLAY_MIN_WIDTH },
      blocked: { kind: 'question', message: 'ask_user: waiting for your answers' },
    },
  );
  return collected;
}
