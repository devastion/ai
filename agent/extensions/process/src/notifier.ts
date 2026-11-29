import { redactTokens } from '@devastion/pi-lib';

import type { ExitInfo } from './manager.ts';

export type Notice = {
  /** One line, for `ctx.ui.notify`. */
  readonly headline: string;
  /** The full text for the model: the headline and the redacted tail. */
  readonly text: string;
};

export type NotifierDeps = {
  readonly now: () => number;
  readonly setTimer: (callback: () => void, ms: number) => number;
  readonly clearTimer: (handle: number) => void;
};

export const NOTICE_WINDOW_MS = 10_000;

type Entry = {
  lastSent: number | undefined;
  pending: ExitInfo[];
  timer: number | undefined;
};

function label(info: Pick<ExitInfo, 'code' | 'signal'>): string {
  return info.code === undefined ? (info.signal ?? 'unknown') : String(info.code);
}

function noticeFor(exits: readonly ExitInfo[]): Notice {
  const last = exits.at(-1);
  if (last === undefined) {
    return { headline: '', text: '' };
  }
  const headline =
    exits.length === 1
      ? `Background process ${last.name} exited with code ${label(last)}.`
      : `Background process ${last.name} exited ${String(exits.length)} times; the last with code ${label(last)}.`;
  const tail = redactTokens(last.tail.join('\n'));
  return { headline, text: tail === '' ? headline : `${headline}\n${tail}` };
}

/**
 * Turns unexpected exits into notices: at most one per process per window. Exits inside the
 * window are merged into one notice that goes out when the window ends; none is dropped.
 */
export class ExitNotifier {
  readonly #deliver: (notice: Notice) => void;
  readonly #deps: NotifierDeps;
  readonly #entries = new Map<string, Entry>();

  public constructor(deliver: (notice: Notice) => void, deps: NotifierDeps) {
    this.#deliver = deliver;
    this.#deps = deps;
  }

  public add(info: ExitInfo): void {
    const entry = this.#entries.get(info.name) ?? {
      lastSent: undefined,
      pending: [],
      timer: undefined,
    };
    this.#entries.set(info.name, entry);
    const now = this.#deps.now();
    if (entry.lastSent === undefined || now - entry.lastSent >= NOTICE_WINDOW_MS) {
      entry.lastSent = now;
      this.#deliver(noticeFor([info]));
      return;
    }
    entry.pending.push(info);
    entry.timer ??= this.#deps.setTimer(
      () => {
        this.#flush(info.name);
      },
      entry.lastSent + NOTICE_WINDOW_MS - now,
    );
  }

  /** Cancels pending timers. Merged exits that did not go out yet are dropped. */
  public dispose(): void {
    for (const entry of this.#entries.values()) {
      if (entry.timer !== undefined) {
        this.#deps.clearTimer(entry.timer);
      }
    }
    this.#entries.clear();
  }

  #flush(name: string): void {
    const entry = this.#entries.get(name);
    if (entry === undefined) {
      return;
    }
    const exits = entry.pending.splice(0);
    entry.timer = undefined;
    entry.lastSent = this.#deps.now();
    this.#deliver(noticeFor(exits));
  }
}

/** Timers backed by `setTimeout`; handles are numbers so tests can fake them the same way. */
export function realTimers(now: () => number): NotifierDeps {
  const timers = new Map<number, NodeJS.Timeout>();
  let next = 0;
  return {
    now,
    setTimer: (callback, ms) => {
      next += 1;
      timers.set(next, setTimeout(callback, ms));
      return next;
    },
    clearTimer: (handle) => {
      const timer = timers.get(handle);
      if (timer !== undefined) {
        clearTimeout(timer);
      }
      timers.delete(handle);
    },
  };
}
