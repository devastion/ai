import { mkdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { afterEach, describe, expect, it } from 'vitest';

import { IDLE, alive, cleanup, node, setup } from './manager-harness.ts';

/*
 * Acceptance criteria here (numbering: README "Acceptance criteria"):
 * AC8 logs, send, stop, restart and list; AC12 the log file; AC14 environment, process group
 * kill, SIGKILL escalation and unexpected exits. AC1-AC7 are in manager.test.ts.
 */

const OCTAL_MODE_DIVISOR = 0o1000;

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
