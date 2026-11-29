/* oxlint-disable eslint/require-await, promise/param-names, typescript/explicit-function-return-type, unicorn/no-useless-undefined, vitest/prefer-to-be-falsy, vitest/prefer-to-be-truthy -- scheduler scenarios step a manual clock; runners are hand-built deferred promises and the `claim` assertions are booleans */
import { describe, expect, it } from 'vitest';

import { Scheduler } from '../src/scheduler.ts';
import { FakeClock, flush } from './fake-pi.ts';

type Pending = { files: readonly string[]; signal: AbortSignal; finish: (v: string) => void };

function setup() {
  const clock = new FakeClock();
  const started: Pending[] = [];
  const scheduler = new Scheduler<string>(
    clock,
    () => 200,
    async (_key, files, signal) =>
      new Promise<string>((finish) => {
        started.push({ files, signal, finish });
      }),
  );
  return { clock, started, scheduler };
}

describe('scheduler', () => {
  it('groups files queued within the debounce window into one run', async () => {
    const { clock, started, scheduler } = setup();
    const runs = ['a', 'b', 'c'].map((f) => scheduler.enqueue('k', f, undefined));
    await clock.advance(199);
    expect(started).toHaveLength(0);
    await clock.advance(1);
    expect(started).toHaveLength(1);
    expect(started[0]?.files).toStrictEqual(['a', 'b', 'c']);
    started[0]?.finish('done');
    await expect(Promise.all(runs.map(async (r) => r.promise))).resolves.toStrictEqual(['done', 'done', 'done']);
  });

  it('restarts the window on every file', async () => {
    const { clock, started, scheduler } = setup();
    scheduler.enqueue('k', 'a', undefined);
    await clock.advance(150);
    scheduler.enqueue('k', 'b', undefined);
    await clock.advance(150);
    expect(started).toHaveLength(0);
    await clock.advance(50);
    expect(started).toHaveLength(1);
  });

  it('never runs one key twice at once and starts the next batch when the first ends', async () => {
    const { clock, started, scheduler } = setup();
    scheduler.enqueue('k', 'a', undefined);
    await clock.advance(200);
    const second = scheduler.enqueue('k', 'b', undefined);
    await clock.advance(500);
    expect(started).toHaveLength(1);
    started[0]?.finish('one');
    await flush();
    expect(started).toHaveLength(2);
    expect(started[1]?.files).toStrictEqual(['b']);
    started[1]?.finish('two');
    await expect(second.promise).resolves.toBe('two');
  });

  it('runs different keys independently', async () => {
    const { clock, started, scheduler } = setup();
    scheduler.enqueue('k1', 'a', undefined);
    scheduler.enqueue('k2', 'a', undefined);
    await clock.advance(200);
    expect(started).toHaveLength(2);
  });

  it('hands the claim to exactly one caller', () => {
    const { scheduler } = setup();
    const run = scheduler.enqueue('k', 'a', undefined);
    expect([run.claim(), run.claim()]).toStrictEqual([true, false]);
  });

  it('aborts the run only when every waiter aborted', async () => {
    const { clock, started, scheduler } = setup();
    const one = new AbortController();
    const two = new AbortController();
    scheduler.enqueue('k', 'a', one.signal);
    scheduler.enqueue('k', 'b', two.signal);
    await clock.advance(200);
    one.abort();
    expect(started[0]?.signal.aborted).toBe(false);
    two.abort();
    expect(started[0]?.signal.aborted).toBe(true);
  });

  it('dispose aborts running batches', async () => {
    const { clock, started, scheduler } = setup();
    scheduler.enqueue('k', 'a', undefined);
    await clock.advance(200);
    scheduler.dispose();
    expect(started[0]?.signal.aborted).toBe(true);
  });
});
