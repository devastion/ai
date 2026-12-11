// Runs a built agent's interactive terminal UI in a private tmux server, for checks that print, JSON and RPC mode
// cannot reach (themes, startup messages, extensions that only run with `ctx.mode === "tui"`).
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

export interface TuiOptions {
  bin: string;
  args?: ReadonlyArray<string>;
  cwd: string;
  /** The agent's whole environment (it starts from an empty one); the pane adds TMUX and TMUX_PANE. */
  env: Record<string, string>;
  width?: number;
  height?: number;
}

export interface Tui {
  /** The pane id, such as `%0`. */
  pane: string;
  /** tmux key names or literal text, as `send-keys` takes them. */
  send(...keys: ReadonlyArray<string>): void;
  /** The visible screen, trailing blank lines removed. */
  screen(): string;
  /** A window option of the pane's window (`@pi_state`), empty when unset. */
  option(name: string): string;
  /** Polls the screen until `test` passes; returns whether it did within `ms`. */
  waitFor(test: (screen: string) => boolean, ms?: number): Promise<boolean>;
  /** Waits until the screen stops changing for `quietMs`, at most `ms`. */
  settle(quietMs?: number, ms?: number): Promise<string>;
  close(): void;
}

const POLL_MS = 100;
const POLL_TIMEOUT_MS = 15_000;
const QUIET_MS = 1000;

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", String.raw`'\''`)}'`;
}

/** The tmux binary on PATH, or undefined when tmux is not installed. */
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
  // The server starts from a clean environment too, so nothing of the calling session leaks into the pane.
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
  // Keep the pane after the agent exits, so a crash leaves its output on screen; turn on extended keys as Pi asks.
  t('set-option', '-g', 'remain-on-exit', 'on');
  t('set-option', '-s', 'extended-keys', 'on');
  const pane = t('display-message', '-p', '#{pane_id}');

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
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
