import { createFakePiCore } from '@devastion/pi-lib/testing';
/* oxlint-disable typescript/promise-function-async -- test doubles record into mutable collections, return pre-resolved promises and are partial fakes of pi's API */
import type { ExtensionContext } from '@earendil-works/pi-coding-agent';
import { vi } from 'vitest';
import type { Mock } from 'vitest';

import { defaultConfig } from '../src/config.ts';
import type { ConfigResult } from '../src/config.ts';
import { createNotify } from '../src/index.ts';
import type { Clock, Deps } from '../src/notifier.ts';
import type { Env, NotifyConfig } from '../src/types.ts';

export type ExecReply = { stdout: string; stderr: string; code: number };
type InputListener = (data: string) => { consume?: boolean } | undefined;

export type FakeClock = Clock & {
  advance: (ms: number) => void;
  readonly pending: () => number;
};

/** Manual time: timers run only when `advance` reaches them. */
export function createClock(start = 1_000_000): FakeClock {
  let current = start;
  let nextId = 0;
  const timers = new Map<number, { at: number; run: () => void }>();
  return {
    now: () => current,
    setTimer: (run, ms) => {
      nextId += 1;
      const id = nextId;
      timers.set(id, { at: current + ms, run });
      return () => {
        timers.delete(id);
      };
    },
    advance: (ms) => {
      const target = current + ms;
      for (;;) {
        const [due] = [...timers.entries()]
          .filter(([, timer]) => timer.at <= target)
          .toSorted((a, b) => a[1].at - b[1].at);
        if (due === undefined) {
          break;
        }
        timers.delete(due[0]);
        current = due[1].at;
        due[1].run();
      }
      current = target;
    },
    pending: () => timers.size,
  };
}

const MS_PER_SECOND = 1000;

export type SetupOptions = {
  config?: Partial<NotifyConfig>;
  warnings?: string[];
  env?: Env;
  platform?: string;
  exec?: (command: string) => ExecReply;
  sessionName?: string | undefined;
};

export type ContextOptions = {
  mode?: string;
  cwd?: string;
  branch?: unknown[];
  tuiMode?: 'regular' | 'fullscreen';
};

export type FakePi = {
  clock: FakeClock;
  exec: Mock<(command: string, args: string[]) => Promise<ExecReply>>;
  fetch: Mock<typeof globalThis.fetch>;
  /** Data written through the captured `tui.terminal.write`. */
  written: string[];
  notices: Array<{ message: string; type: string | undefined }>;
  widgets: Map<string, unknown>;
  inputListeners: Set<InputListener>;
  context: (options?: ContextOptions) => ExtensionContext;
  emit: (name: string, event: unknown, ctx: ExtensionContext) => Promise<void>;
  command: (name: string, args: string, ctx: ExtensionContext) => Promise<void>;
  handlerCount: (name: string) => number;
  idle: () => Promise<void>;
  /** Sends a focus report as the terminal would: through the registered input listeners. */
  report: (data: string) => void;
};

export function assistantEntry(text: string, stopReason = 'stop'): unknown {
  return {
    type: 'message',
    message: { role: 'assistant', stopReason, content: [{ type: 'text', text }] },
  };
}

type Recorded = Pick<FakePi, 'written' | 'notices' | 'widgets' | 'inputListeners'>;

function buildContext(recorded: Recorded, options: ContextOptions): ExtensionContext {
  const tui = {
    mode: options.tuiMode ?? 'regular',
    terminal: {
      write: (data: string) => {
        recorded.written.push(data);
      },
    },
  };
  return {
    mode: options.mode ?? 'tui',
    cwd: options.cwd ?? '/work/proj',
    sessionManager: { getBranch: () => options.branch ?? [] },
    ui: {
      notify: (message: string, type?: string) => {
        recorded.notices.push({ message, type });
      },
      setWidget: (id: string, factory: unknown) => {
        if (typeof factory === 'function') {
          recorded.widgets.set(id, factory);
          (factory as (tui: unknown, theme: unknown) => unknown)(tui, {});
        } else {
          recorded.widgets.delete(id);
        }
      },
      onTerminalInput: (listener: InputListener) => {
        recorded.inputListeners.add(listener);
        return () => {
          recorded.inputListeners.delete(listener);
        };
      },
    },
  } as unknown as ExtensionContext;
}

function buildDeps(options: SetupOptions, clock: FakeClock, fetch: FakePi['fetch']): Deps {
  const config: NotifyConfig = { ...defaultConfig(), terminal: 'osc9', ...options.config };
  const result: ConfigResult = { config, warnings: options.warnings ?? [] };
  return {
    loadConfig: () => Promise.resolve(result),
    clock,
    env: options.env ?? {},
    platform: options.platform ?? 'darwin',
    fetch,
  };
}

export function createFakePi(options: SetupOptions = {}): FakePi {
  const clock = createClock();
  const recorded: Recorded = {
    written: [],
    notices: [],
    widgets: new Map(),
    inputListeners: new Set(),
  };
  const exec = vi.fn<(command: string, args: string[]) => Promise<ExecReply>>((command) =>
    Promise.resolve(options.exec?.(command) ?? { stdout: '', stderr: '', code: 0 }),
  );
  const fetch = vi.fn<typeof globalThis.fetch>(() => Promise.resolve(new Response('ok')));
  const sessionName = 'sessionName' in options ? options.sessionName : 'auth';
  const core = createFakePiCore({ api: { exec, getSessionName: () => sessionName } });
  const notifier = createNotify(core.api, buildDeps(options, clock, fetch));
  return {
    ...recorded,
    clock,
    exec,
    fetch,
    context: (contextOptions = {}) => buildContext(recorded, contextOptions),
    emit: async (name, event, ctx) => {
      await core.emit(name, event, ctx);
    },
    command: core.command,
    handlerCount: core.handlerCount,
    idle: async () => {
      await notifier.idle();
    },
    report: (data) => {
      for (const listener of recorded.inputListeners) {
        if (listener(data)?.consume === true) {
          return;
        }
      }
    },
  };
}

export type Session = { fake: FakePi; ctx: ExtensionContext };

/** A fake pi with the extension loaded and `session_start` delivered. */
export async function startSession(options: SetupOptions = {}, contextOptions: ContextOptions = {}): Promise<Session> {
  const fake = createFakePi(options);
  const ctx = fake.context(contextOptions);
  await fake.emit('session_start', { reason: 'startup' }, ctx);
  return { fake, ctx };
}

/** One agent run of `seconds`, from `agent_start` to `agent_settled`. */
export async function runAgent(session: Session, seconds: number, aborted = false): Promise<void> {
  await session.fake.emit('agent_start', {}, session.ctx);
  session.fake.clock.advance(seconds * MS_PER_SECOND);
  await session.fake.emit('agent_settled', { aborted }, session.ctx);
}

export const FOCUS_ENABLE = '\u001B[?1004h';
export const FOCUS_DISABLE = '\u001B[?1004l';

/** The expected OSC 9 sequence for a notification text. */
export function osc9(text: string): string {
  return `\u001B]9;${text}\u0007`;
}

/** Text of the last `ctx.ui.notify`, or `''`. */
export function lastNotice(fake: FakePi): string {
  return fake.notices.at(-1)?.message ?? '';
}

/** The OSC 9 notifications among everything written to the terminal. */
export function notifications(fake: FakePi): string[] {
  return fake.written.filter((data) => data.startsWith('\u001B]9;'));
}
