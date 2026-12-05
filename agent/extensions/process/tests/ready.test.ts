import { describe, expect, it } from 'vitest';

import { waitForReady } from '../src/ready.ts';
import type { ReadyDeps, ReadySource } from '../src/ready.ts';

function source(existing: string[] = []): {
  source: ReadySource;
  emit: (line: string) => void;
  exit: () => void;
  subscribers: () => number;
} {
  const listeners = new Set<(line: string) => void>();
  const { promise, resolve } = Promise.withResolvers<boolean>();
  return {
    source: {
      existing,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
      exited: promise,
    },
    emit: (line) => {
      for (const listener of listeners) {
        listener(line);
      }
    },
    exit: () => {
      resolve(true);
    },
    subscribers: () => listeners.size,
  };
}

function net(open: (host: string, port: number) => boolean): ReadyDeps & { hosts: string[] } {
  const hosts: string[] = [];
  return {
    hosts,
    connect: async (host, port) => {
      hosts.push(host);
      await Promise.resolve();
      return open(host, port);
    },
  };
}

const NONE = { pattern: undefined, port: undefined, timeoutMs: 5000 } as const;

describe('waitForReady', () => {
  it('is ready on a pattern match in a new line and unsubscribes', async () => {
    const s = source();
    const wait = waitForReady(
      { ...NONE, pattern: /listening/u },
      s.source,
      net(() => false),
    );
    s.emit('booting');
    s.emit('listening on 3000');

    await expect(wait).resolves.toStrictEqual({ kind: 'ready', via: 'pattern' });
    expect(s.subscribers()).toBe(0);
  });

  it('is ready when the pattern is already in the log', async () => {
    const s = source(['listening']);

    await expect(
      waitForReady(
        { ...NONE, pattern: /listening/u },
        s.source,
        net(() => false),
      ),
    ).resolves.toStrictEqual({ kind: 'ready', via: 'pattern' });
  });

  it('polls the port on both loopback families until it opens', async () => {
    const s = source();
    let calls = 0;
    const deps = net(() => {
      calls += 1;
      return calls > 4;
    });
    const outcome = await waitForReady({ ...NONE, port: 3000, pollMs: 5 }, s.source, deps);

    expect(outcome).toStrictEqual({ kind: 'ready', via: 'port' });
    expect(deps.hosts.slice(0, 2)).toStrictEqual(['127.0.0.1', '::1']);
  });

  it('counts a server that binds only ::1 as ready', async () => {
    const s = source();
    const deps = net((host) => host === '::1');

    await expect(waitForReady({ ...NONE, port: 3000, pollMs: 5 }, s.source, deps)).resolves.toStrictEqual({
      kind: 'ready',
      via: 'port',
    });
  });

  it('reports an exit before readiness', async () => {
    const s = source();
    const wait = waitForReady(
      { ...NONE, pattern: /never/u },
      s.source,
      net(() => false),
    );
    s.exit();

    await expect(wait).resolves.toStrictEqual({ kind: 'exited' });
  });

  it('times out', async () => {
    const s = source();

    await expect(
      waitForReady(
        { ...NONE, pattern: /never/u, timeoutMs: 20 },
        s.source,
        net(() => false),
      ),
    ).resolves.toStrictEqual({ kind: 'timeout' });
    expect(s.subscribers()).toBe(0);
  });

  it('aborts, also when the signal is already aborted', async () => {
    const s = source();
    const controller = new AbortController();
    const wait = waitForReady(
      { ...NONE, pattern: /never/u, signal: controller.signal },
      s.source,
      net(() => false),
    );
    controller.abort();

    await expect(wait).resolves.toStrictEqual({ kind: 'aborted' });
    await expect(
      waitForReady(
        { ...NONE, pattern: /x/u, signal: controller.signal },
        source().source,
        net(() => false),
      ),
    ).resolves.toStrictEqual({ kind: 'aborted' });
  });
});
