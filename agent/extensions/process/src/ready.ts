/** Waits for a started process to be ready. Pure of Node I/O: the TCP probe is injected. */

export type ReadyOutcome =
  | { readonly kind: 'ready'; readonly via: 'pattern' | 'port' }
  | { readonly kind: 'exited' }
  | { readonly kind: 'timeout' }
  | { readonly kind: 'aborted' };

export type ReadyDeps = {
  /** Resolves true when `host:port` accepts a TCP connection; never rejects. */
  readonly connect: (host: string, port: number) => Promise<boolean>;
};

export type ReadySource = {
  /** Lines already in the log. */
  readonly existing: readonly string[];
  /** Calls `listener` for each new line; returns the unsubscribe function. */
  readonly subscribe: (listener: (line: string) => void) => () => void;
  /** Resolves when the process has exited. */
  readonly exited: Promise<unknown>;
};

export type ReadyOptions = {
  readonly pattern: RegExp | undefined;
  readonly port: number | undefined;
  readonly timeoutMs: number;
  readonly pollMs?: number;
  readonly signal?: AbortSignal | undefined;
};

export const POLL_MS = 250;
/** Both loopback families: a server may bind only one of them. */
export const LOOPBACK_V4 = '127.0.0.1';
export const LOOPBACK_V6 = '::1';

export async function portOpen(deps: ReadyDeps, port: number): Promise<boolean> {
  const [v4, v6] = await Promise.all([
    deps.connect(LOOPBACK_V4, port),
    deps.connect(LOOPBACK_V6, port),
  ]);
  return v4 || v6;
}

type Settle = (outcome: ReadyOutcome) => void;

type PortWatch = {
  readonly deps: ReadyDeps;
  readonly port: number;
  readonly pollMs: number;
  readonly settle: Settle;
  readonly done: () => boolean;
};

function watchPort(watch: PortWatch): () => void {
  let timer: NodeJS.Timeout | undefined;
  async function poll(): Promise<void> {
    const open = await portOpen(watch.deps, watch.port);
    if (watch.done()) {
      return;
    }
    if (open) {
      watch.settle({ kind: 'ready', via: 'port' });
    } else {
      timer = setTimeout(() => {
        void poll();
      }, watch.pollMs);
    }
  }
  void poll();
  return () => {
    clearTimeout(timer);
  };
}

async function watchExit(exited: Promise<unknown>, settle: Settle): Promise<void> {
  await exited;
  settle({ kind: 'exited' });
}

/** Resolves with the first of: pattern match, open port, exit, timeout, abort. */
export async function waitForReady(
  options: ReadyOptions,
  source: ReadySource,
  deps: ReadyDeps,
): Promise<ReadyOutcome> {
  const { pattern, port, signal } = options;
  const { promise, resolve } = Promise.withResolvers<ReadyOutcome>();
  let finished = false;
  const cleanups: Array<() => void> = [];
  function settle(outcome: ReadyOutcome): void {
    if (!finished) {
      finished = true;
      for (const cleanup of cleanups) {
        cleanup();
      }
      resolve(outcome);
    }
  }

  if (signal?.aborted === true) {
    settle({ kind: 'aborted' });
    const outcome = await promise;
    return outcome;
  }
  if (pattern !== undefined) {
    if (source.existing.some((line) => pattern.test(line))) {
      settle({ kind: 'ready', via: 'pattern' });
      const outcome = await promise;
      return outcome;
    }
    cleanups.push(
      source.subscribe((line) => {
        if (pattern.test(line)) {
          settle({ kind: 'ready', via: 'pattern' });
        }
      }),
    );
  }
  const timeout = setTimeout(() => {
    settle({ kind: 'timeout' });
  }, options.timeoutMs);
  cleanups.push(() => {
    clearTimeout(timeout);
  });
  function onAbort(): void {
    settle({ kind: 'aborted' });
  }
  signal?.addEventListener('abort', onAbort, { once: true });
  cleanups.push(() => {
    signal?.removeEventListener('abort', onAbort);
  });
  void watchExit(source.exited, settle);
  if (port !== undefined) {
    cleanups.push(
      watchPort({ deps, port, pollMs: options.pollMs ?? POLL_MS, settle, done: () => finished }),
    );
  }
  const outcome = await promise;
  return outcome;
}
