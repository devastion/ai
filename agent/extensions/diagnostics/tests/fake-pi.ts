/* oxlint-disable typescript/promise-function-async -- test doubles record into mutable arrays and are partial fakes of pi's API */
/* oxlint-disable typescript/explicit-function-return-type, typescript/explicit-module-boundary-types -- the harness wires a whole fake session; its return type is inferred and exported as `Harness` */
/* oxlint-disable eslint/no-await-in-loop -- the manual clock drains timers in order, wraps setImmediate in a promise and keys timers by number */
import { createFakePiCore } from '@devastion/pi-lib/testing';
import type { ExecResult } from '@earendil-works/pi-coding-agent';

import type { Deps } from '../src/index.ts';

const FLUSH_TURNS = 5;

export async function flush(): Promise<void> {
  for (let i = 0; i < FLUSH_TURNS; i += 1) {
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
  }
}

/** Manual clock: timers fire only when a test calls `advance`. */
export class FakeClock {
  public now = 0;
  #next = 1;
  readonly #timers = new Map<number, { at: number; callback: () => void }>();

  public setTimeout = (callback: () => void, ms: number): unknown => {
    const id = this.#next++;
    this.#timers.set(id, { at: this.now + ms, callback });
    return id;
  };

  public clearTimeout = (handle: unknown): void => {
    this.#timers.delete(handle as number);
  };

  public async advance(ms: number): Promise<void> {
    const target = this.now + ms;
    for (;;) {
      await flush();
      const [due] = [...this.#timers.entries()].filter(([, t]) => t.at <= target).toSorted((a, b) => a[1].at - b[1].at);
      if (due === undefined) {
        break;
      }
      this.#timers.delete(due[0]);
      this.now = due[1].at;
      due[1].callback();
    }
    this.now = target;
    await flush();
  }
}

export type ExecCall = {
  command: string;
  args: string[];
  options: { cwd?: string; signal?: AbortSignal; timeout?: number } | undefined;
};

export type Responder = (call: ExecCall) => ExecResult | Promise<ExecResult>;

export function ok(stdout: string, code = stdout === '' ? 0 : 1): ExecResult {
  return { stdout, stderr: '', code, killed: false, truncated: false };
}

export type HarnessOptions = {
  /** Existing files: path to content. */
  files?: Record<string, string>;
  /** Executable paths. */
  bins?: string[];
  respond?: Responder;
  trusted?: boolean;
  globalConfigPath?: string;
  cwd?: string;
};

export function createHarness(options: HarnessOptions = {}) {
  const clock = new FakeClock();
  const calls: ExecCall[] = [];
  const messages: Array<{ message: Record<string, unknown>; options: unknown }> = [];
  const notifications: Array<{ message: string; type: string | undefined }> = [];
  const statuses = new Map<string, string | undefined>();
  const cwd = options.cwd ?? '/repo';
  const files = options.files ?? { [`${cwd}/tsconfig.json`]: '{}' };
  const bins = new Set(options.bins ?? [`${cwd}/node_modules/.bin/tsc`]);
  const respond: Responder = options.respond ?? (() => ok(''));

  const core = createFakePiCore({
    api: {
      exec: (command: string, args: string[], opts: ExecCall['options']) => {
        const call = { command, args, options: opts };
        calls.push(call);
        return Promise.resolve(respond(call));
      },
      sendMessage: (message: Record<string, unknown>, opts: unknown) => {
        messages.push({ message, options: opts });
        return Promise.resolve();
      },
    },
  });

  const deps: Deps = {
    clock,
    rootFs: { exists: (p) => p in files, read: (p) => files[p] },
    binFs: { isExecutable: (p) => bins.has(p) },
    env: { PATH: '' },
    tmpDir: '/tmp',
    globalConfigPath: options.globalConfigPath ?? '/nonexistent/diagnostics.json',
  };

  function ctx(signal?: AbortSignal) {
    return {
      cwd,
      signal,
      isProjectTrusted: () => options.trusted ?? true,
      ui: {
        notify: (message: string, type?: string) => {
          notifications.push({ message, type });
        },
        setStatus: (key: string, text: string | undefined) => {
          statuses.set(key, text);
        },
      },
    };
  }

  let counter = 0;
  return {
    core,
    clock,
    calls,
    messages,
    notifications,
    statuses,
    deps,
    ctx,
    start: () => core.emit('session_start', { type: 'session_start' }, ctx()),
    agentStart: () => core.emit('agent_start', { type: 'agent_start' }, ctx()),
    settle: () => core.emit('agent_settled', { type: 'agent_settled', aborted: false }, ctx()),
    result: (
      path: string,
      extra: { tool?: string; isError?: boolean; signal?: AbortSignal; parent?: string } = {},
    ): Promise<unknown> => {
      counter += 1;
      return core.emit(
        'tool_result',
        {
          type: 'tool_result',
          toolName: extra.tool ?? 'edit',
          toolCallId: `call-${counter}`,
          ...(extra.parent === undefined ? {} : { parentToolCallId: extra.parent }),
          input: { path },
          content: [{ type: 'text', text: 'edited' }],
          isError: extra.isError ?? false,
        },
        ctx(extra.signal),
      );
    },
  };
}

export type Harness = ReturnType<typeof createHarness>;
