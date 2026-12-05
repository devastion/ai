import { describe, expect, it } from 'vitest';

import { installExitGuards } from '../src/lifecycle.ts';
import type { ExitInfo } from '../src/manager.ts';
import { ExitNotifier, NOTICE_WINDOW_MS } from '../src/notifier.ts';
import type { Notice } from '../src/notifier.ts';
import { fakeProc } from './fake-pi.ts';

/* AC15 (throttle and merge) and AC16 (exit and signal handlers), without real time or signals. */

function exit(name: string, code: number, tail: string[] = []): ExitInfo {
  return { name, code, signal: undefined, tail, notify: true };
}

function clock(): {
  deps: ConstructorParameters<typeof ExitNotifier>[1];
  advance: (ms: number) => void;
} {
  let now = 1000;
  let nextId = 0;
  const timers = new Map<number, { at: number; run: () => void }>();
  return {
    deps: {
      now: () => now,
      setTimer: (run, ms) => {
        nextId += 1;
        timers.set(nextId, { at: now + ms, run });
        return nextId;
      },
      clearTimer: (id) => {
        timers.delete(id);
      },
    },
    advance: (ms) => {
      now += ms;
      for (const [id, timer] of timers) {
        if (timer.at <= now) {
          timers.delete(id);
          timer.run();
        }
      }
    },
  };
}

describe('exit notifier', () => {
  it('sends the first exit at once and merges the ones inside the window', () => {
    const c = clock();
    const notices: Notice[] = [];
    const notifier = new ExitNotifier((notice) => {
      notices.push(notice);
    }, c.deps);
    notifier.add(exit('web', 1, ['first']));
    c.advance(2000);
    notifier.add(exit('web', 2, ['second']));
    c.advance(2000);
    notifier.add(exit('web', 3, ['third']));

    expect(notices.map((notice) => notice.headline)).toStrictEqual(['Background process web exited with code 1.']);

    c.advance(NOTICE_WINDOW_MS);

    expect(notices.map((notice) => notice.headline)).toStrictEqual([
      'Background process web exited with code 1.',
      'Background process web exited 2 times; the last with code 3.',
    ]);
    expect(notices[1]?.text).toContain('third');
  });

  it('keeps a window per process and sends again after the window', () => {
    const c = clock();
    const notices: Notice[] = [];
    const notifier = new ExitNotifier((notice) => {
      notices.push(notice);
    }, c.deps);
    notifier.add(exit('a', 1));
    notifier.add(exit('b', 1));
    c.advance(NOTICE_WINDOW_MS);
    notifier.add(exit('a', 2));

    expect(notices).toHaveLength(3);
  });

  it('drops pending timers on dispose', () => {
    const c = clock();
    const notices: Notice[] = [];
    const notifier = new ExitNotifier((notice) => {
      notices.push(notice);
    }, c.deps);
    notifier.add(exit('a', 1));
    notifier.add(exit('a', 2));
    notifier.dispose();
    c.advance(NOTICE_WINDOW_MS * 2);

    expect(notices).toHaveLength(1);
  });
});

describe('exit guards', () => {
  it('kills on exit and removes every handler', () => {
    const proc = fakeProc();
    let kills = 0;
    const remove = installExitGuards(() => {
      kills += 1;
    }, proc);
    proc.listeners.get('exit')?.[0]?.();

    expect(kills).toBe(1);

    remove();

    expect(['exit', 'SIGTERM', 'SIGHUP'].map((event) => proc.listenerCount(event))).toStrictEqual([0, 0, 0]);
  });

  it('kills on a signal and re-raises it when nobody else listens', () => {
    const proc = fakeProc();
    let kills = 0;
    installExitGuards(() => {
      kills += 1;
    }, proc);
    proc.listeners.get('SIGHUP')?.[0]?.();

    expect(kills).toBe(1);
    expect(proc.kills).toStrictEqual(['SIGHUP']);
  });

  it('does not re-raise when another listener handles the signal', () => {
    const proc = fakeProc();
    installExitGuards((): void => undefined, proc);
    proc.on('SIGTERM', (): void => undefined);
    proc.listeners.get('SIGTERM')?.[0]?.();

    expect(proc.kills).toStrictEqual([]);
  });
});
