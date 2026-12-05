import { mkdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { afterEach, describe, expect, it } from 'vitest';

import { IDLE, alive, cleanup, node, setup } from './manager-harness.ts';

const OCTAL_MODE_DIVISOR = 0o1000;

describe('process manager files, environment and kill', () => {
  afterEach(cleanup);

  it('aC12: writes a private log file as output arrives', async () => {
    const { manager, dir } = await setup();
    await manager.start({
      name: 'logged',
      root: dir,
      command: node(`console.log("one"); setTimeout(() => console.error("two"), 50); ${IDLE}`),
      ready: { pattern: 'two' },
    });
    await sleep(100);
    const path = manager.get('logged')?.logPath ?? '';

    expect(path).toMatch(/logs\/logged-\d+\.log$/u);
    await expect(readFile(path, 'utf8')).resolves.toBe('one\n! two\n');

    const file = await stat(path);

    expect(file.mode % OCTAL_MODE_DIVISOR).toBe(0o600);

    const dirInfo = await stat(join(dir, 'logs'));

    expect(dirInfo.mode % OCTAL_MODE_DIVISOR).toBe(0o700);
  });

  it('aC14: gives the child quiet-output variables that the config can override', async () => {
    const { manager, dir } = await setup({ env: { CI: 'override', EXTRA: 'x' } });
    await manager.start({
      name: 'env',
      root: dir,
      command: node(
        `console.log([process.env.CI, process.env.NO_COLOR, process.env.FORCE_COLOR, process.env.EXTRA].join("|")); ${IDLE}`,
      ),
      ready: { pattern: String.raw`\|` },
    });

    expect(manager.logs({ name: 'env', since: 'start' }).text).toMatch(/\noverride\|1\|0\|x$/u);
  });

  it('aC14: stops the whole process group', async () => {
    const { manager, dir } = await setup();
    await manager.start({
      name: 'tree',
      root: dir,
      command: node(
        `const c = require("child_process").spawn("sleep", ["100"], { stdio: "ignore" }); console.log("gc " + c.pid); ${IDLE}`,
      ),
      ready: { pattern: '^gc ' },
    });
    const { text } = manager.logs({ name: 'tree', since: 'start' });
    const pid = Number(/gc (?<pid>\d+)/u.exec(text)?.groups?.['pid']);

    expect({ alive: alive(pid) }).toStrictEqual({ alive: true });

    await manager.stop('tree');
    await sleep(100);

    expect({ alive: alive(pid) }).toStrictEqual({ alive: false });
  });

  it('aC14: escalates to SIGKILL after the grace period', async () => {
    const { manager, dir } = await setup({ stopGraceSec: 0.2 });
    await manager.start({
      name: 'stubborn',
      root: dir,
      command: node(`process.on("SIGTERM", () => {}); console.log("ready"); ${IDLE}`),
      ready: { pattern: 'ready' },
    });
    const result = await manager.stop('stubborn');

    expect(result.text).toMatch(/^stubborn stopped \(exit SIGKILL\)/u);
  });

  it('aC14: reports an unexpected exit through the hook, once', async () => {
    const { manager, dir, exits } = await setup();
    await manager.start({
      name: 'crash',
      root: dir,
      command: node('console.log("up"); setTimeout(() => { console.log("dying"); process.exit(2); }, 800)'),
      ready: { pattern: 'up' },
    });
    await sleep(1600);

    expect(exits).toHaveLength(1);
    expect(exits[0]).toMatchObject({ name: 'crash', code: 2, notify: true, tail: ['up', 'dying'] });
  });

  it('kills every group synchronously', async () => {
    const { manager, dir } = await setup();
    await manager.start({ name: 'k', root: dir, command: node(IDLE) });
    const pid = manager.get('k')?.pid ?? 0;
    manager.killAll();
    await sleep(300);

    expect({ alive: alive(pid) }).toStrictEqual({ alive: false });
  });

  it('ac14: kills children left in the group when the shell exits', async () => {
    const { manager, dir } = await setup();
    const result = await manager.start({
      name: 'leaky',
      root: dir,
      command: 'sleep 100 & echo "child $!"; sleep 0.5',
      ready: { pattern: String.raw`^child \d+$` },
    });
    const pid = Number(/child (?<pid>\d+)/u.exec(result.text)?.groups?.['pid']);

    expect({ alive: alive(pid) }).toStrictEqual({ alive: true });

    await manager.get('leaky')?.exited;
    await sleep(200);

    expect({ alive: alive(pid) }).toStrictEqual({ alive: false });
  });

  it('ac8: reports an exit during send as an error that names the code', async () => {
    const { manager, dir, exits } = await setup();
    await manager.start({
      name: 'quitter',
      root: dir,
      command: node(
        'process.stdin.on("data", () => { console.log("bye"); process.exit(5); }); setInterval(() => {}, 1000)',
      ),
    });
    const sent = await manager.send({ name: 'quitter', input: 'quit' });

    expect(sent).toStrictEqual({
      text: 'sent to quitter\nbye\nquitter exited with code 5',
      isError: true,
    });
    // The result told the agent, so no notice follows.
    expect(exits.map((exit) => exit.notify)).toStrictEqual([false]);
  });

  it('ac8: restart with a command takes cwd from the call, default the project root', async () => {
    const { manager, dir } = await setup();
    await mkdir(join(dir, 'sub'));
    const command = node(`console.log("up"); ${IDLE}`);
    const ready = { pattern: 'up' };
    await manager.start({ name: 'r', root: dir, cwd: 'sub', command, ready });

    expect(manager.get('r')?.cwd).toBe(join(dir, 'sub'));

    await manager.restart({ name: 'r', root: dir });

    expect(manager.get('r')?.cwd).toBe(join(dir, 'sub'));

    await manager.restart({ name: 'r', root: dir, command, ready });

    expect(manager.get('r')?.cwd).toBe(dir);
  });

  it('ac12: opens the log exclusively, so an existing file is never written through', async () => {
    const { manager, dir } = await setup({}, () => 1_700_000_000_000);
    const base = { name: 'dup', root: dir, command: node(`console.log("x"); ${IDLE}`) };
    await manager.start(base);
    await manager.stop('dup');
    // Same name at the same start time: the same path, which now exists.
    await manager.start(base);
    const second = manager.get('dup');
    await sleep(100);

    expect(second?.logFailure).toContain('EEXIST');
  });
});
