import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getShellConfig } from '@earendil-works/pi-coding-agent';
import { killGroup } from '../exec.ts';
import { RingBuffer } from './ring-buffer.ts';

export type ProcessStatus = 'running' | 'exited' | 'stopped' | 'failed';

export interface ManagedProcess {
  id: number;
  command: string;
  cwd: string;
  pid: number | undefined;
  status: ProcessStatus;
  exitCode: number | null;
  signal: string | null;
  error?: string;
  buffer: RingBuffer;
  readCursor: number;
  logFile: string;
}

export type WaitOutcome =
  | { kind: 'matched'; line: string; lineNumber: number }
  | { kind: 'exited' }
  | { kind: 'timeout' }
  | { kind: 'aborted' };

export interface ProcessLimits {
  maxProcesses: number;
  bufferLines: number;
}

const STOP_GRACE_MS = 2000;
const KILL_WAIT_MS = 1000;

function timeout(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms).unref();
  });
}

function matcher(
  proc: ManagedProcess,
  pattern: RegExp,
  from: number,
): () => WaitOutcome | undefined {
  let cursor = from;
  return () => {
    const { lines, next } = proc.buffer.since(cursor);
    const first = next - lines.length;
    cursor = next;
    const index = lines.findIndex((line) => pattern.test(line));
    if (index !== -1) {
      return {
        kind: 'matched',
        line: lines[index] ?? '',
        lineNumber: first + index + 1,
      };
    }
    const partial = proc.buffer.partialLine;
    if (partial !== '' && pattern.test(partial)) {
      return { kind: 'matched', line: partial, lineNumber: next + 1 };
    }
    return undefined;
  };
}

export class ProcessManager {
  readonly #processes = new Map<number, ManagedProcess>();
  readonly #exits = new Map<number, Promise<void>>();
  readonly #closes = new Map<number, Promise<void>>();
  readonly #outputListeners = new Map<number, Set<() => void>>();
  readonly #logDir: string;
  #nextId = 1;

  constructor(logDir: string) {
    this.#logDir = logDir;
  }

  get(id: number): ManagedProcess | undefined {
    return this.#processes.get(id);
  }

  list(): Array<ManagedProcess> {
    return [...this.#processes.values()];
  }

  running(): number {
    return this.list().filter((p) => p.status === 'running').length;
  }

  async start(
    command: string,
    cwd: string,
    limits: ProcessLimits,
  ): Promise<ManagedProcess> {
    if (this.running() >= limits.maxProcesses) {
      throw new Error(
        `${limits.maxProcesses} processes are already running (the limit "maxProcesses"): stop one first (process list shows them)`,
      );
    }
    this.#forgetFinished(limits.maxProcesses);
    mkdirSync(this.#logDir, { recursive: true });
    const id = this.#nextId;
    this.#nextId += 1;
    const proc: ManagedProcess = {
      id,
      command,
      cwd,
      pid: undefined,
      status: 'running',
      exitCode: null,
      signal: null,
      buffer: new RingBuffer(limits.bufferLines),
      readCursor: 0,
      logFile: join(this.#logDir, `${id}.log`),
    };
    writeFileSync(proc.logFile, '');
    this.#processes.set(id, proc);

    const { shell, args } = getShellConfig();
    const child = spawn(shell, [...args, command], {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
    });
    proc.pid = child.pid;
    const log = this.#logWriter(proc);
    const onData = (chunk: string): void => {
      proc.buffer.push(chunk);
      log(chunk);
      this.#notify(id);
    };
    child.stdout.setEncoding('utf8').on('data', onData);
    child.stderr.setEncoding('utf8').on('data', onData);

    const { promise: exited, resolve: finish } = Promise.withResolvers<void>();
    this.#exits.set(id, exited);
    const { promise: closed, resolve: close } = Promise.withResolvers<void>();
    this.#closes.set(id, closed);
    const started = new Promise<void>((resolve) => {
      child.once('spawn', resolve);
      child.once('error', (error) => {
        proc.status = 'failed';
        proc.error = error.message;
        finish();
        close();
        resolve();
      });
    });
    child.once('exit', (code, signal) => {
      if (proc.status === 'running') {
        proc.status = 'exited';
      }
      proc.exitCode = code;
      proc.signal = signal;
      finish();
    });
    child.once('close', () => {
      proc.buffer.flush();
      close();
    });
    await started;
    return proc;
  }

  async waitFor(
    proc: ManagedProcess,
    pattern: RegExp,
    from: number,
    timeoutMs: number,
    signal: AbortSignal | undefined,
  ): Promise<WaitOutcome> {
    const closed = this.#closes.get(proc.id) ?? Promise.resolve();
    const listeners = this.#outputListeners.get(proc.id) ?? new Set();
    this.#outputListeners.set(proc.id, listeners);
    const { promise, resolve } = Promise.withResolvers<WaitOutcome>();
    const findMatch = matcher(proc, pattern, from);
    const check = (): void => {
      const match = findMatch();
      if (match) {
        resolve(match);
      }
    };
    const timer = setTimeout(() => {
      resolve({ kind: 'timeout' });
    }, timeoutMs);
    const onAbort = (): void => {
      resolve({ kind: 'aborted' });
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    listeners.add(check);
    void closed.then(() => {
      resolve(findMatch() ?? { kind: 'exited' });
    });
    if (signal?.aborted === true) {
      onAbort();
    }
    check();
    try {
      return await promise;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      listeners.delete(check);
    }
  }

  #notify(id: number): void {
    for (const listener of this.#outputListeners.get(id) ?? []) {
      listener();
    }
  }

  async stop(id: number): Promise<ManagedProcess | undefined> {
    const proc = this.#processes.get(id);
    if (!proc || proc.status !== 'running' || proc.pid === undefined) {
      return proc;
    }
    proc.status = 'stopped';
    const exited = this.#exits.get(id) ?? Promise.resolve();
    killGroup(proc.pid, 'SIGTERM');
    await Promise.race([exited, timeout(STOP_GRACE_MS)]);
    killGroup(proc.pid, 'SIGKILL');
    await Promise.race([exited, timeout(KILL_WAIT_MS)]);
    return proc;
  }

  killAll(): void {
    for (const proc of this.#processes.values()) {
      if (proc.pid === undefined) {
        continue;
      }
      if (proc.status === 'running') {
        proc.status = 'stopped';
      }
      killGroup(proc.pid, 'SIGKILL');
    }
  }

  removeLogs(): void {
    rmSync(this.#logDir, { recursive: true, force: true });
  }

  #logWriter(proc: ManagedProcess): (chunk: string) => void {
    let lines = 0;
    return (chunk) => {
      appendFileSync(proc.logFile, chunk);
      lines += chunk.split('\n').length - 1;
      if (lines > 2 * proc.buffer.capacity) {
        const kept = proc.buffer.snapshot();
        const end = proc.buffer.hasPartialLine ? '' : '\n';
        writeFileSync(proc.logFile, `${kept.join('\n')}${end}`);
        lines = kept.length - (proc.buffer.hasPartialLine ? 1 : 0);
      }
    };
  }

  #forgetFinished(keep: number): void {
    const finished = this.list().filter((p) => p.status !== 'running');
    for (const proc of finished.slice(0, Math.max(0, finished.length - keep))) {
      this.#processes.delete(proc.id);
      this.#exits.delete(proc.id);
      this.#closes.delete(proc.id);
      this.#outputListeners.delete(proc.id);
    }
  }
}
