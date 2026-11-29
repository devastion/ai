/* oxlint-disable promise/avoid-new -- the event bus and abort signals are callback APIs */
import type { EventBus } from '@earendil-works/pi-coding-agent';

import { extractBrief } from './prompt.ts';

/** Sends the prompt to a writer model and resolves with its raw reply. Must reject when `signal` aborts. */
export type Runner = (prompt: string, signal: AbortSignal) => Promise<string>;

export type Outcome =
  | { readonly kind: 'ok'; readonly brief: string }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'failed'; readonly message: string };

export const AGENT_TYPE = 'handoff-writer';
const PING_TIMEOUT_MS = 1000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function failure(message: string): Outcome {
  return { kind: 'failed', message: `Handoff failed: ${message}.` };
}

async function rejectOnAbort(signal: AbortSignal): Promise<never> {
  if (!signal.aborted) {
    await new Promise<void>((resolve) => {
      signal.addEventListener(
        'abort',
        () => {
          resolve();
        },
        { once: true },
      );
    });
  }
  throw new Error('aborted');
}

/**
 * Runs the writer and maps every way it can end to an `Outcome`. `cancel` is the Esc signal.
 * The runner is raced against the abort so a runner that ignores its signal cannot hang.
 */
export async function generateBrief(options: {
  readonly runner: Runner;
  readonly prompt: string;
  readonly timeoutMs: number;
  readonly cancel: AbortSignal;
}): Promise<Outcome> {
  const timeout = AbortSignal.timeout(options.timeoutMs);
  const signal = AbortSignal.any([timeout, options.cancel]);
  try {
    const reply = await Promise.race([
      options.runner(options.prompt, signal),
      rejectOnAbort(signal),
    ]);
    if (options.cancel.aborted) {
      return { kind: 'cancelled' };
    }
    const brief = extractBrief(reply);
    return brief === '' ? failure('the model returned no brief') : { kind: 'ok', brief };
  } catch (error: unknown) {
    if (options.cancel.aborted) {
      return { kind: 'cancelled' };
    }
    return timeout.aborted ? failure('timed out') : failure(describe(error));
  }
}

type Reply = { readonly success: boolean; readonly data?: unknown; readonly error?: unknown };

async function request(
  events: EventBus,
  channel: string,
  payload: Record<string, unknown>,
  limit: { readonly signal: AbortSignal; readonly timeoutMs?: number },
): Promise<Reply> {
  const requestId = crypto.randomUUID();
  const reply = await new Promise<Reply>((resolve, reject) => {
    const cleanups: Array<() => void> = [];
    function finish(): void {
      for (const cleanup of cleanups) {
        cleanup();
      }
    }
    function onAbort(): void {
      finish();
      reject(new Error('aborted'));
    }
    cleanups.push(
      events.on(`${channel}:reply:${requestId}`, (raw) => {
        finish();
        resolve(isRecord(raw) ? { ...raw, success: raw['success'] === true } : { success: false });
      }),
    );
    limit.signal.addEventListener('abort', onAbort, { once: true });
    cleanups.push(() => {
      limit.signal.removeEventListener('abort', onAbort);
    });
    if (limit.timeoutMs !== undefined) {
      const timer = setTimeout(() => {
        finish();
        reject(new Error('subagents unavailable'));
      }, limit.timeoutMs);
      cleanups.push(() => {
        clearTimeout(timer);
      });
    }
    events.emit(channel, { requestId, ...payload });
  });
  return reply;
}

type Settled = { readonly ok: boolean; readonly result: string; readonly error: string };

function parseSettled(raw: unknown, ok: boolean): { id: string; settled: Settled } | undefined {
  if (!isRecord(raw) || typeof raw['id'] !== 'string') {
    return undefined;
  }
  const result = typeof raw['result'] === 'string' ? raw['result'] : '';
  const error = typeof raw['error'] === 'string' ? raw['error'] : `agent ${String(raw['status'])}`;
  return { id: raw['id'], settled: { ok, result, error } };
}

function consume(events: EventBus, id: string, settled: Settled): void {
  if (settled.ok) {
    events.emit('subagents:rpc:consume', { requestId: crypto.randomUUID(), agentId: id });
  }
}

/** Collects settle events until the spawned id is known, then resolves with that agent's. */
function createWaiter(events: EventBus): {
  readonly wait: (id: string, signal: AbortSignal) => Promise<Settled>;
  readonly stop: () => void;
} {
  const early = new Map<string, Settled>();
  let wanted: string | undefined;
  let deliver: ((settled: Settled) => void) | undefined;
  function handle(raw: unknown, ok: boolean): void {
    const entry = parseSettled(raw, ok);
    if (entry === undefined) {
      return;
    }
    if (entry.id !== wanted) {
      early.set(entry.id, entry.settled);
      return;
    }
    // Synchronous, so pi-subagents sees the result as consumed before it decides to notify.
    consume(events, entry.id, entry.settled);
    deliver?.(entry.settled);
  }
  const offCompleted = events.on('subagents:completed', (raw) => {
    handle(raw, true);
  });
  const offFailed = events.on('subagents:failed', (raw) => {
    handle(raw, false);
  });
  return {
    wait: async (id, signal) => {
      wanted = id;
      const settledEarly = early.get(id);
      if (settledEarly !== undefined) {
        consume(events, id, settledEarly);
        return settledEarly;
      }
      const settled = await new Promise<Settled>((resolve, reject) => {
        deliver = resolve;
        signal.addEventListener(
          'abort',
          () => {
            reject(new Error('aborted'));
          },
          { once: true },
        );
      });
      return settled;
    },
    stop: () => {
      offCompleted();
      offFailed();
    },
  };
}

/**
 * Spawns the `handoff-writer` agent through pi-subagents' event-bus RPC (docs/rpc.md): ping,
 * spawn, then wait for `subagents:completed` or `subagents:failed` with the spawned id. The
 * result is consumed synchronously inside the completion handler so no notification reaches
 * the main agent. `options.signal` stops the subagent on abort.
 */
export function createBusRunner(events: EventBus): Runner {
  return async (prompt, signal) => {
    await request(events, 'subagents:rpc:ping', {}, { signal, timeoutMs: PING_TIMEOUT_MS });
    const waiter = createWaiter(events);
    try {
      const reply = await request(
        events,
        'subagents:rpc:spawn',
        { type: AGENT_TYPE, prompt, options: { description: 'Write handoff brief', signal } },
        { signal },
      );
      const id = isRecord(reply.data) ? reply.data['id'] : undefined;
      if (!reply.success || typeof id !== 'string') {
        throw new Error(typeof reply.error === 'string' ? reply.error : 'spawn failed');
      }
      const settled = await waiter.wait(id, signal);
      if (!settled.ok) {
        throw new Error(settled.error);
      }
      return settled.result;
    } finally {
      waiter.stop();
    }
  };
}
