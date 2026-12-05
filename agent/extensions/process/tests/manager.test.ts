import { setInterval as ticks, setTimeout as sleep } from 'node:timers/promises';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { IDLE, canBindIpv6, cleanup, freePort, node, setup } from './manager-harness.ts';

/*
 * Acceptance criteria here (numbering: README "Acceptance criteria"):
 * AC1 ready by pattern, AC2 ready by port (127.0.0.1 and ::1), AC3 start without a ready check,
 * AC4 early exit, AC5 ready timeout, AC6 abort, AC7 start validation.
 * AC8, AC12 and AC14 are in manager-actions.test.ts.
 */

const HAS_IPV6 = await canBindIpv6();

describe('process manager start', () => {
  afterEach(async () => {
    // Vitest can start teardown before the timed-out test body reaches its finally block.
    if (vi.isFakeTimers()) {
      vi.useRealTimers();
    }
    await cleanup();
  });

  it('aC1: is ready when a log line matches the pattern', async () => {
    const { manager, dir } = await setup();
    const result = await manager.start({
      name: 'web',
      root: dir,
      command: node(`console.log("booting"); setTimeout(() => console.log("server listening"), 100); ${IDLE}`),
      ready: { pattern: 'listening' },
    });

    expect(result).toMatchObject({ isError: false });
    expect(result.text).toMatch(/^web ready in \d+\.\ds \(pid \d+\)\nbooting\nserver listening$/u);
    expect(manager.running().map((job) => job.name)).toStrictEqual(['web']);
  });

  it('aC2: is ready when the port accepts a connection', async () => {
    const { manager, dir } = await setup();
    const port = await freePort();
    const result = await manager.start({
      name: 'api',
      root: dir,
      command: node(`require("net").createServer().listen(${String(port)}, "127.0.0.1"); ${IDLE}`),
      ready: { port },
    });

    expect(result.text).toMatch(/^api ready in /u);
    expect(manager.status().running[0]).toMatchObject({ name: 'api', port });
  });

  it.runIf(HAS_IPV6)('aC2: counts a server bound only to ::1 as ready', async () => {
    const { manager, dir } = await setup();
    const port = await freePort();
    const result = await manager.start({
      name: 'v6',
      root: dir,
      command: node(`require("net").createServer().listen(${String(port)}, "::1"); ${IDLE}`),
      ready: { port },
    });

    expect(result.text).toMatch(/^v6 ready in /u);
  });

  it('aC3: reports the first output of a start without a ready check', async () => {
    const { manager, dir } = await setup();
    const result = await manager.start({
      name: 'watch',
      root: dir,
      command: node(`console.log("hello"); ${IDLE}`),
    });

    expect(result).toMatchObject({ isError: false });
    expect(result.text).toMatch(/^watch started \(pid \d+\)\nhello$/u);
  });

  it('aC4: reports an early exit as an error with the last lines', async () => {
    const { manager, dir, exits } = await setup();
    const result = await manager.start({
      name: 'bad',
      root: dir,
      command: node('console.log("boom"); process.exit(3)'),
      ready: { pattern: 'never' },
    });

    expect(result).toMatchObject({ isError: true });
    expect(result.text).toMatch(/^bad exited with code 3 after \d+\.\ds\nboom$/u);
    // The start result told the agent, so no exit notice is due.
    expect(exits.map((exit) => exit.notify)).toStrictEqual([false]);
  });

  it('aC5: keeps a process that is running but not ready after the timeout', async ({ signal }) => {
    const { manager, dir } = await setup();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const pending = manager.start(
        {
          name: 'slow',
          root: dir,
          command: node(`console.log("warming"); ${IDLE}`),
          ready: { pattern: 'never', timeoutSec: 0.3 },
        },
        signal,
      );

      // Poll on Node's real clock so child I/O cannot consume the readiness deadline.
      for await (const _ of ticks(10, undefined, { signal })) {
        if (manager.get('slow')?.buffer.tail(1).includes('warming') === true) {
          break;
        }
      }
      await vi.advanceTimersByTimeAsync(299);

      await expect(Promise.race([pending, Promise.resolve('pending')])).resolves.toBe('pending');

      await vi.advanceTimersByTimeAsync(1);

      await expect(Promise.race([pending, Promise.resolve('pending')])).resolves.toStrictEqual({
        text: 'slow is running but not ready after 0.3s\nwarming',
        isError: false,
      });
      expect(manager.get('slow')?.state).toBe('running');
    } finally {
      vi.useRealTimers();
    }
  });

  it('aC6: stops the process when the start is aborted', async () => {
    const { manager, dir } = await setup();
    const controller = new AbortController();
    setTimeout(() => {
      controller.abort();
    }, 150);
    const result = await manager.start(
      { name: 'gone', root: dir, command: node(IDLE), ready: { pattern: 'never' } },
      controller.signal,
    );

    expect(result).toStrictEqual({ text: 'start aborted; gone stopped', isError: true });
    expect(manager.get('gone')?.state).toBe('exited');
  });

  it('aC7: refuses a bad name, a duplicate and too many processes', async () => {
    const { manager, dir } = await setup({ maxProcesses: 1 });
    const base = { root: dir, command: node(IDLE) };
    const bad = await manager.start({ ...base, name: 'Bad Name' });

    expect(bad).toMatchObject({ isError: true });

    const first = await manager.start({ ...base, name: 'one' });

    expect(first).toMatchObject({ isError: false });

    const pid = manager.get('one')?.pid;
    const duplicate = await manager.start({ ...base, name: 'one' });

    expect(duplicate).toStrictEqual({
      text: `one is already running (pid ${String(pid)}). Use restart or another name.`,
      isError: true,
    });

    const crowded = await manager.start({ ...base, name: 'two' });

    expect(crowded.text).toContain('maxProcesses');
  });

  it('aC7: refuses a cwd outside the project or missing, and accepts a subdirectory', async () => {
    const { manager, dir } = await setup();
    const base = { root: dir, command: node(IDLE) };
    const outside = await manager.start({ ...base, name: 'a', cwd: '..' });

    expect(outside.text).toContain('outside the project');

    const missing = await manager.start({ ...base, name: 'a', cwd: 'nope' });

    expect(missing.text).toContain('does not exist');

    const inside = await manager.start({ ...base, name: 'a', cwd: '.' });

    expect(inside).toMatchObject({ isError: false });
  });

  it('aC7: allows reusing the name of an exited process', async () => {
    const { manager, dir } = await setup();
    await manager.start({ name: 'once', root: dir, command: node('process.exit(0)') });
    await sleep(100);
    const again = await manager.start({ name: 'once', root: dir, command: node(IDLE) });

    expect(again).toMatchObject({ isError: false });
  });

  it('ac7: two parallel starts of one name leave one process and one refusal', async () => {
    const { manager, dir } = await setup();
    const base = { name: 'twin', root: dir, command: node(IDLE) };
    const results = await Promise.all([manager.start(base), manager.start(base)]);

    expect(results.map((result) => result.isError).toSorted((a, b) => Number(a) - Number(b))).toStrictEqual([
      false,
      true,
    ]);
    expect(manager.running()).toHaveLength(1);

    const refused = results.find((result) => result.isError);

    expect(refused?.text).toContain('already running');
  });

  it('ac7: parallel starts beyond maxProcesses are refused', async () => {
    const { manager, dir } = await setup({ maxProcesses: 2 });
    const results = await Promise.all(
      ['a', 'b', 'c', 'd'].map(async (name) => {
        const result = await manager.start({ name, root: dir, command: node(IDLE) });
        return result;
      }),
    );

    expect(results.filter((result) => !result.isError)).toHaveLength(2);
    expect(results.filter((result) => result.text.includes('maxProcesses'))).toHaveLength(2);
    expect(manager.running()).toHaveLength(2);
  });

  it('ac7: a failed start releases its name and slot', async () => {
    const { manager, dir } = await setup({ maxProcesses: 1 });
    const missing = await manager.start({ name: 'a', root: dir, command: node(IDLE), cwd: 'nope' });

    expect(missing).toMatchObject({ isError: true });

    const ok = await manager.start({ name: 'a', root: dir, command: node(IDLE) });

    expect(ok).toMatchObject({ isError: false });
  });

  it('ac7: refuses to start after dispose, also when dispose runs during a start', async () => {
    const { manager, dir } = await setup();
    const pending = manager.start({ name: 'late', root: dir, command: node(IDLE) });
    await manager.dispose(100);
    const result = await pending;

    expect(result).toMatchObject({ isError: true });
    expect(manager.running()).toHaveLength(0);

    const again = await manager.start({ name: 'after', root: dir, command: node(IDLE) });

    expect(again).toStrictEqual({ text: 'the process manager is shut down', isError: true });
    expect(manager.get('after')).toBeUndefined();
  });
});
