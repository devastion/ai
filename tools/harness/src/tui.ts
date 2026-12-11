import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

export interface TuiOptions {
  bin: string;
  args?: ReadonlyArray<string>;
  cwd: string;
  env: Record<string, string>;
  width?: number;
  height?: number;
}

export interface Tui {
  pane: string;
  send(...keys: ReadonlyArray<string>): void;
  screen(): string;
  option(name: string): string;
  waitFor(test: (screen: string) => boolean, ms?: number): Promise<boolean>;
  settle(quietMs?: number, ms?: number): Promise<string>;
  close(): void;
}

const POLL_MS = 100;
const POLL_TIMEOUT_MS = 15_000;
const QUIET_MS = 1000;
const EXIT_TIMEOUT_MS = 5000;
const EXIT_POLL_MS = 20;

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function waitForExit(pid: number): void {
  const pause = new Int32Array(new SharedArrayBuffer(4));
  const end = Date.now() + EXIT_TIMEOUT_MS;
  while (isRunning(pid) && Date.now() < end) {
    Atomics.wait(pause, 0, 0, EXIT_POLL_MS);
  }
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", String.raw`'\''`)}'`;
}

export function findTmux(): string | undefined {
  const found = spawnSync('/bin/sh', ['-c', 'command -v tmux'], {
    encoding: 'utf8',
  });
  const path = found.stdout.trim();
  return found.status === 0 && path !== '' ? path : undefined;
}

export function startTui(options: TuiOptions): Tui {
  const tmux = findTmux();
  if (tmux === undefined) {
    throw new Error('tmux is not on PATH');
  }
  const dir = mkdtempSync(join(tmpdir(), 'harness-tui-'));
  const socket = join(dir, 'tmux.sock');
  const serverEnv = { PATH: '/usr/bin:/bin', TERM: 'xterm-256color' };
  const t = (...args: ReadonlyArray<string>): string =>
    execFileSync(tmux, ['-S', socket, ...args], {
      encoding: 'utf8',
      env: serverEnv,
    }).replace(/\n+$/, '');

  const assignments = Object.entries(options.env).map(
    ([key, value]) => `${key}=${shellQuote(value)}`,
  );
  const command = [
    'exec env -i',
    ...assignments,
    'TMUX="$TMUX" TMUX_PANE="$TMUX_PANE"',
    ...[options.bin, ...(options.args ?? [])].map(shellQuote),
  ].join(' ');
  t(
    '-f',
    '/dev/null',
    'new-session',
    '-d',
    '-x',
    String(options.width ?? 160),
    '-y',
    String(options.height ?? 45),
    '-c',
    options.cwd,
    command,
  );
  t('set-option', '-g', 'remain-on-exit', 'on');
  t('set-option', '-s', 'extended-keys', 'on');
  const pane = t('display-message', '-p', '#{pane_id}');
  const pid = Number(t('display-message', '-p', '-t', pane, '#{pane_pid}'));

  const screen = (): string => t('capture-pane', '-p', '-t', pane);
  return {
    pane,
    send: (...keys) => {
      t('send-keys', '-t', pane, ...keys);
    },
    screen,
    option: (name) => t('display-message', '-p', '-t', pane, `#{${name}}`),
    async waitFor(test, ms = POLL_TIMEOUT_MS) {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        if (test(screen())) {
          return true;
        }
        await sleep(POLL_MS);
      }
      return test(screen());
    },
    async settle(quietMs = QUIET_MS, ms = POLL_TIMEOUT_MS) {
      const end = Date.now() + ms;
      let last = screen();
      let since = Date.now();
      while (Date.now() < end && Date.now() - since < quietMs) {
        await sleep(POLL_MS);
        const now = screen();
        if (now !== last) {
          last = now;
          since = Date.now();
        }
      }
      return last;
    },
    close: () => {
      spawnSync(tmux, ['-S', socket, 'kill-server'], { env: serverEnv });
      if (Number.isInteger(pid) && pid > 0) {
        waitForExit(pid);
      }
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
