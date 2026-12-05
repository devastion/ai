import { setTimeout as sleep } from 'node:timers/promises';

import { afterEach, describe, expect, it } from 'vitest';

import { IDLE, cleanup, node, setup } from './manager-harness.ts';

/*
 * Acceptance criteria here (numbering: README "Acceptance criteria"):
 * AC8 logs, send, stop, restart and list; AC12 the log file; AC14 environment, process group
 * kill, SIGKILL escalation and unexpected exits. AC1-AC7 are in manager.test.ts.
 */

describe('process manager logs', () => {
  afterEach(cleanup);

  it('aC8: reads from a cursor, from the start, filtered, with stderr marked', async () => {
    const { manager, dir } = await setup();
    await manager.start({
      name: 'chatty',
      root: dir,
      command: node(
        `console.log("a1"); setTimeout(() => console.error("e1"), 50); setTimeout(() => console.log("a2"), 150); setTimeout(() => console.log("late"), 500); ${IDLE}`,
      ),
      ready: { pattern: 'a2' },
    });

    // The start result already showed the first lines.
    expect(manager.logs({ name: 'chatty' }).text).toBe('chatty · running · 0 new lines');

    await sleep(700);

    expect(manager.logs({ name: 'chatty' }).text).toBe('chatty · running · 1 new lines\nlate');

    const all = manager.logs({ name: 'chatty', since: 'start' }).text;

    expect(all).toContain('a1');
    expect(all).toContain('! e1');

    const errors = manager.logs({ name: 'chatty', since: 'start', filter: '^!' }).text;

    expect(errors).toMatch(/\n! e1$/u);

    const last = manager.logs({ name: 'chatty', since: 'start', lines: 1 }).text;

    expect(last).toMatch(/\nlate$/u);
  });

  it('aC8: /ps logs does not move the cursor', async () => {
    const { manager, dir } = await setup();
    await manager.start({
      name: 'p',
      root: dir,
      command: node(`console.log("go"); setTimeout(() => console.log("x"), 300); ${IDLE}`),
      ready: { pattern: 'go' },
    });
    await sleep(600);

    expect(manager.logs({ name: 'p' }, false).text).toBe('p · running · 1 new lines\nx');
    expect(manager.logs({ name: 'p' }).text).toBe('p · running · 1 new lines\nx');
    expect(manager.logs({ name: 'p' }).text).toBe('p · running · 0 new lines');
  });

  it('aC8: tells how many older lines were dropped and where the full log is', async () => {
    const { manager, dir } = await setup({ bufferLines: 3 });
    await manager.start({
      name: 'flood',
      root: dir,
      command: node(`for (let i = 1; i <= 10; i++) console.log("l" + i); ${IDLE}`),
      ready: { pattern: 'l10' },
    });
    const { text } = manager.logs({ name: 'flood', since: 'start' });

    expect(text).toMatch(
      /^flood · running · 3 new lines\nl8\nl9\nl10\n7 older lines dropped; full log: .+flood-\d+\.log$/u,
    );
  });

  it('aC8: reports an unknown name with the running names', async () => {
    const { manager, dir } = await setup();
    await manager.start({ name: 'srv', root: dir, command: node(IDLE) });

    expect(manager.logs({ name: 'nope' })).toStrictEqual({
      text: 'no process named nope. Running: srv',
      isError: true,
    });
  });
});

describe('process manager send, stop, restart and list', () => {
  afterEach(cleanup);

  it('aC8: sends a line to stdin and shows the next second of output', async () => {
    const { manager, dir } = await setup();
    await manager.start({
      name: 'repl',
      root: dir,
      command: node(`process.stdin.on("data", (d) => console.log("got " + d.toString().trim())); ${IDLE}`),
    });
    const sent = await manager.send({ name: 'repl', input: 'hello' });

    expect(sent).toStrictEqual({ text: 'sent to repl\ngot hello', isError: false });

    await manager.stop('repl');
    const after = await manager.send({ name: 'repl', input: 'x' });

    expect(after).toMatchObject({ isError: true });
  });

  it('aC8: stops with SIGTERM and reports the exit', async () => {
    const { manager, dir, exits } = await setup();
    await manager.start({ name: 'srv', root: dir, command: node(`console.log("up"); ${IDLE}`) });
    const result = await manager.stop('srv');

    expect(result).toStrictEqual({ text: 'srv stopped (exit SIGTERM)\nup', isError: false });
    // Stopped by the agent: no exit notice.
    expect(exits).toStrictEqual([]);
    await expect(manager.stop('nope')).resolves.toStrictEqual({
      text: 'no process named nope. Running: none',
      isError: true,
    });
  });

  it('aC8: restarts with the original or a new command', async () => {
    const { manager, dir } = await setup();
    await manager.start({
      name: 'app',
      root: dir,
      command: node(`console.log("v1"); ${IDLE}`),
      ready: { pattern: 'v1' },
    });
    const firstPid = manager.get('app')?.pid;
    const same = await manager.restart({ name: 'app', root: dir });

    expect(same.text).toMatch(/^app ready in .*\nv1$/u);
    expect(manager.get('app')?.pid).not.toBe(firstPid);

    const changed = await manager.restart({
      name: 'app',
      root: dir,
      command: node(`console.log("v2"); ${IDLE}`),
      ready: { pattern: 'v2' },
    });

    expect(changed.text).toMatch(/\nv2$/u);
    expect(manager.running()).toHaveLength(1);
  });

  it('aC8: lists running and exited processes', async () => {
    const { manager, dir } = await setup();
    await manager.start({ name: 'srv', root: dir, command: node(IDLE) });
    await manager.start({ name: 'done', root: dir, command: node('process.exit(0)') });
    await sleep(100);
    const lines = manager.list(dir).split('\n');

    expect(lines[0]).toMatch(/^srv · \d+ · running \d+s · \. · .+/u);
    expect(lines[1]).toMatch(/^done · \d+ · exited 0 · \. · .+/u);
  });
});
