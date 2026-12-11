import { describe, expect, it } from 'vite-plus/test';
import { TerminalManager } from '../src/terminal/manager.ts';
import type { Tmux, TmuxResult } from '../src/terminal/manager.ts';

interface Fake extends Tmux {
  calls: Array<ReadonlyArray<string>>;
  screens: Array<string>;
  dead: boolean;
}

function ok(stdout = ''): TmuxResult {
  return { code: 0, stdout, stderr: '' };
}

function fakeTmux(screens: Array<string>): Fake {
  const fake: Fake = {
    calls: [],
    screens,
    dead: false,
    run: (args) => {
      fake.calls.push(args);
      const command = args[5];
      if (command === 'list-sessions') {
        return Promise.resolve(
          ok(`py-1\t${fake.dead ? '1\t3' : '0\t'}\nother\t0\t\n`),
        );
      }
      if (command === 'capture-pane') {
        return Promise.resolve(
          ok(fake.screens.length > 1 ? fake.screens.shift() : fake.screens[0]),
        );
      }
      return Promise.resolve(ok());
    },
    runSync: (args) => {
      fake.calls.push(args);
    },
  };
  return fake;
}

const start = {
  slug: 'py',
  command: 'python3',
  cwd: '/w',
  width: 80,
  height: 24,
};

describe('TerminalManager', () => {
  it('numbers sessions and lists only its own', async () => {
    const manager = new TerminalManager(fakeTmux(['>>> ']), 's');
    const session = await manager.start(start);
    expect(session.name).toBe('py-1');
    expect(await manager.list()).toEqual([
      { name: 'py-1', command: 'python3', running: true, exitCode: undefined },
    ]);
  });

  it('refuses a session it did not start', async () => {
    const manager = new TerminalManager(fakeTmux(['']), 's');
    await expect(manager.sendText('other', 'x')).rejects.toThrow(
      /no session other/,
    );
  });

  it('drops trailing blank lines and keeps the last N', async () => {
    const manager = new TerminalManager(fakeTmux(['a\nb\nc\n\n\n']), 's');
    await manager.start(start);
    const screen = await manager.read('py-1', 2);
    expect(screen.lines).toEqual(['b', 'c']);
  });

  it('polls until the pattern appears', async () => {
    const tmux = fakeTmux(['loading', 'loading', 'ready\n>>> ']);
    const manager = new TerminalManager(tmux, 's');
    await manager.start(start);
    const outcome = await manager.wait({
      name: 'py-1',
      matches: (s) => s.includes('>>>'),
      timeoutMs: 5000,
      lines: 50,
      signal: undefined,
    });
    expect(outcome.matched).toBe(true);
    expect(outcome.lines).toEqual(['ready', '>>> ']);
  });

  it('gives up at the timeout with the last screen', async () => {
    const manager = new TerminalManager(fakeTmux(['still loading']), 's');
    await manager.start(start);
    const outcome = await manager.wait({
      name: 'py-1',
      matches: () => false,
      timeoutMs: 300,
      lines: 50,
      signal: undefined,
    });
    expect(outcome).toMatchObject({ matched: false, cancelled: false });
    expect(outcome.lines).toEqual(['still loading']);
  });

  it('stops waiting when the program exits or the call is aborted', async () => {
    const tmux = fakeTmux(['Traceback']);
    const manager = new TerminalManager(tmux, 's');
    await manager.start(start);
    tmux.dead = true;
    const exited = await manager.wait({
      name: 'py-1',
      matches: () => false,
      timeoutMs: 60_000,
      lines: 50,
      signal: undefined,
    });
    expect(exited.session).toMatchObject({ running: false, exitCode: 3 });

    tmux.dead = false;
    const controller = new AbortController();
    controller.abort();
    const aborted = await manager.wait({
      name: 'py-1',
      matches: () => false,
      timeoutMs: 60_000,
      lines: 50,
      signal: controller.signal,
    });
    expect(aborted.cancelled).toBe(true);
  });

  it('kills the private server on shutdown even when list dropped every session', async () => {
    const tmux = fakeTmux(['']);
    const manager = new TerminalManager(tmux, 's');
    await manager.start({ ...start, slug: 'gone' });
    expect(await manager.list()).toEqual([]);
    manager.shutdown();
    expect(tmux.calls.at(-1)?.at(-1)).toBe('kill-server');
  });

  it('kills the private server on shutdown only when it started a session', async () => {
    const idle = fakeTmux(['']);
    new TerminalManager(idle, 's').shutdown();
    expect(idle.calls).toEqual([]);

    const busy = fakeTmux(['']);
    const manager = new TerminalManager(busy, 's');
    await manager.start(start);
    manager.shutdown();
    expect(busy.calls.at(-1)).toEqual([
      '-u',
      '-L',
      's',
      '-f',
      '/dev/null',
      'kill-server',
    ]);
  });
});
