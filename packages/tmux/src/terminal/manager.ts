import { execFile, execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import {
  captureArgs,
  killServerArgs,
  killSessionArgs,
  listSessionsArgs,
  newSessionArgs,
  sendKeysArgs,
  sendTextArgs,
} from './args.ts';

const TMUX_TIMEOUT_MS = 5000;
const POLL_MS = 250;

export interface TmuxResult {
  code: number;
  stdout: string;
  stderr: string;
}

export interface Tmux {
  run(args: ReadonlyArray<string>): Promise<TmuxResult>;
  runSync(args: ReadonlyArray<string>): void;
}

export interface SessionInfo {
  name: string;
  command: string;
  running: boolean;
  exitCode: number | undefined;
}

export interface Screen {
  session: SessionInfo;
  lines: Array<string>;
}

export interface WaitResult extends Screen {
  matched: boolean;
  cancelled: boolean;
}

export interface StartRequest {
  slug: string;
  command: string | undefined;
  cwd: string;
  width: number;
  height: number;
}

export interface WaitRequest {
  name: string;
  matches: (screen: string) => boolean;
  timeoutMs: number;
  lines: number;
  signal: AbortSignal | undefined;
}

function delay(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    function done(): void {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    }
    signal?.addEventListener('abort', done, { once: true });
  });
}

export const execTmux: Tmux = {
  run: (args) =>
    new Promise((resolve) => {
      execFile(
        'tmux',
        [...args],
        { timeout: TMUX_TIMEOUT_MS, encoding: 'utf8' },
        (error, stdout, stderr) => {
          const code =
            error === null
              ? 0
              : typeof error.code === 'number'
                ? error.code
                : 1;
          resolve({ code, stdout, stderr: stderr || (error?.message ?? '') });
        },
      );
    }),
  runSync: (args) => {
    try {
      execFileSync('tmux', [...args], {
        stdio: 'ignore',
        timeout: TMUX_TIMEOUT_MS,
      });
    } catch {
      return undefined;
    }
  },
};

function withoutTrailingBlank(text: string): Array<string> {
  const lines = text.split('\n');
  while (lines.length > 0 && lines.at(-1)?.trim() === '') {
    lines.pop();
  }
  return lines;
}

export class TerminalManager {
  readonly #tmux: Tmux;
  readonly #socket: string;
  readonly #commands = new Map<string, string>();
  #counter = 0;
  #started = false;
  #socketPath: string | undefined;

  constructor(tmux: Tmux, socket: string) {
    this.#tmux = tmux;
    this.#socket = socket;
  }

  get socket(): string {
    return this.#socket;
  }

  async #run(args: ReadonlyArray<string>): Promise<string> {
    const result = await this.#tmux.run(args);
    if (result.code !== 0) {
      throw new Error(`terminal: tmux failed: ${result.stderr.trim()}`);
    }
    return result.stdout;
  }

  #known(name: string): string {
    const command = this.#commands.get(name);
    if (command === undefined) {
      throw new Error(
        `terminal: no session ${name} (terminal list shows the known ones)`,
      );
    }
    return command;
  }

  async start(request: StartRequest): Promise<SessionInfo> {
    this.#counter += 1;
    const name = `${request.slug}-${this.#counter}`;
    const printed = await this.#run(
      newSessionArgs(this.#socket, {
        name,
        cwd: request.cwd,
        width: request.width,
        height: request.height,
        command: request.command,
      }),
    );
    this.#started = true;
    this.#socketPath ??= printed.trim() || undefined;
    const command = request.command ?? 'shell';
    this.#commands.set(name, command);
    return { name, command, running: true, exitCode: undefined };
  }

  async sendText(name: string, text: string): Promise<void> {
    this.#known(name);
    await this.#run(sendTextArgs(this.#socket, name, text));
  }

  async sendKeys(name: string, keys: ReadonlyArray<string>): Promise<void> {
    this.#known(name);
    await this.#run(sendKeysArgs(this.#socket, name, keys));
  }

  async list(): Promise<Array<SessionInfo>> {
    if (this.#commands.size === 0) {
      return [];
    }
    const result = await this.#tmux.run(listSessionsArgs(this.#socket));
    const live = new Map<string, SessionInfo>();
    if (result.code === 0) {
      for (const line of result.stdout.split('\n')) {
        const [name = '', dead, status] = line.split('\t');
        const command = this.#commands.get(name);
        if (command !== undefined) {
          live.set(name, {
            name,
            command,
            running: dead !== '1',
            exitCode: dead === '1' ? Number(status) : undefined,
          });
        }
      }
    }
    for (const name of this.#commands.keys()) {
      if (!live.has(name)) {
        this.#commands.delete(name);
      }
    }
    return [...live.values()];
  }

  async #info(name: string): Promise<SessionInfo> {
    const command = this.#known(name);
    const found = (await this.list()).find((s) => s.name === name);
    if (found === undefined) {
      throw new Error(`terminal: session ${name} (${command}) is gone`);
    }
    return found;
  }

  async read(name: string, lines: number): Promise<Screen> {
    const session = await this.#info(name);
    const text = await this.#run(captureArgs(this.#socket, name, lines));
    return { session, lines: withoutTrailingBlank(text).slice(-lines) };
  }

  async wait(request: WaitRequest): Promise<WaitResult> {
    const deadline = Date.now() + request.timeoutMs;
    for (;;) {
      const screen = await this.read(request.name, request.lines);
      const matched = request.matches(screen.lines.join('\n'));
      const cancelled = request.signal?.aborted === true;
      if (
        matched ||
        cancelled ||
        !screen.session.running ||
        Date.now() >= deadline
      ) {
        return { ...screen, matched, cancelled };
      }
      await delay(
        Math.min(POLL_MS, Math.max(0, deadline - Date.now())),
        request.signal,
      );
    }
  }

  async stop(name: string): Promise<SessionInfo> {
    const session = await this.#info(name);
    await this.#run(killSessionArgs(this.#socket, name));
    this.#commands.delete(name);
    return session;
  }

  shutdown(): void {
    if (!this.#started) {
      return;
    }
    this.#started = false;
    this.#commands.clear();
    this.#tmux.runSync(killServerArgs(this.#socket));
    if (this.#socketPath !== undefined) {
      rmSync(this.#socketPath, { force: true });
    }
  }
}
