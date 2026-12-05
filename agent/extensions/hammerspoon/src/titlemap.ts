import { basename } from 'node:path';

import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import type { Session } from './types.ts';

const MAX_CWD_LENGTH = 32;
const MIN_WRITE_INTERVAL_MS = 250;
const C0_END = 31;
const DEL = 127;
const C1_END = 159;

/**
 * Replaces C0, DEL and C1 control characters with a space, so a directory name cannot end the
 * title sequence or start another escape sequence. Not in the source; pi's terminal layer does the
 * same, and this keeps the extension safe if another UI writes the title raw.
 */
export function titleSafe(text: string): string {
  let out = '';
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    out += code <= C0_END || (code >= DEL && code <= C1_END) ? ' ' : char;
  }
  return out;
}

export type TitleMapOptions = {
  /** The session of the same extension instance, set by its core. */
  getSession: () => Session | null;
  enabled?: () => boolean;
  /** No title is written before this settles, so a disabled feature never flashes a title. */
  ready?: Promise<void>;
};

export type TitleMap = {
  /** Cancels a pending write and resets the title to `pi`. Idempotent. */
  stop: () => void;
};

/**
 * Writes `π <dir> <glyph> ‹<tag>›` to the terminal title. State lives in this call. The owner calls
 * `stop` on shutdown, before it awaits network cleanup, so no pending write fires meanwhile.
 */
export function installTitleMap(pi: ExtensionAPI, options: TitleMapOptions): TitleMap {
  const { getSession } = options;
  const enabled = options.enabled ?? ((): boolean => true);
  const ready = options.ready ?? Promise.resolve();
  let lastWrite = 0;
  let pending: ReturnType<typeof setTimeout> | null = null;
  let current = '';
  let write: ((title: string) => void) | null = null;
  let loaded = false;
  let glyph = '○';
  function send(): void {
    pending = null;
    lastWrite = Date.now();
    write?.(current);
  }
  function set(next: string): void {
    glyph = next;
    const s = getSession();
    if (!loaded || !enabled() || !s || !write) {
      return;
    }
    const dir = titleSafe(basename(s.cwd).slice(0, MAX_CWD_LENGTH)) || '/';
    current = `π ${dir} ${glyph} ‹${titleSafe(s.titleTag)}›`;
    if (pending) {
      clearTimeout(pending);
    }
    const wait = MIN_WRITE_INTERVAL_MS - (Date.now() - lastWrite);
    if (wait <= 0) {
      send();
    } else {
      pending = setTimeout(send, wait);
      pending.unref();
    }
  }
  async function start(): Promise<void> {
    await ready;
    loaded = true;
    set(glyph);
  }
  void start();
  pi.on('session_start', (_event, ctx) => {
    if (ctx.hasUI) {
      write = (title) => {
        ctx.ui.setTitle(title);
      };
      set('○');
    }
  });
  pi.on('agent_start', () => {
    set('●');
  });
  pi.on('agent_settled', (event, ctx) => {
    const last = ctx.sessionManager
      .getBranch()
      .findLast((entry) => entry.type === 'message' && entry.message.role === 'assistant');
    set(
      event.aborted ||
        (last?.type === 'message' &&
          last.message.role === 'assistant' &&
          last.message.stopReason === 'error')
        ? '✗'
        : '✓',
    );
  });
  function stop(): void {
    if (pending) {
      clearTimeout(pending);
    }
    pending = null;
    if (lastWrite) {
      write?.('pi');
    }
    write = null;
    lastWrite = 0;
  }
  return { stop };
}
