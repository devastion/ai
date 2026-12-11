// Background processes of one session: started through the shell like bash does, each in its own process group so
// stopping or ending the session kills what it started too. Output goes to a ring buffer and a bounded log file.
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
  /** For exited and stopped processes: the exit code, or null when a signal ended it. */
  exitCode: number | null;
  signal: string | null;
  /** Why a process failed to start. */
  error?: string;
  buffer: RingBuffer;
  /** Absolute line number of the first line the model has not read. */
  readCursor: number;
  logFile: string;
}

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

export class ProcessManager {
  readonly #processes = new Map<number, ManagedProcess>();
  readonly #exits = new Map<number, Promise<void>>();
  readonly #logDir: string;
  #nextId = 1;

  /** `logDir`: where this session's log files go; created when the first process starts. */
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

  /** Starts `command` in the shell. Throws when the limit of running processes is reached. */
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
    };
    child.stdout.setEncoding('utf8').on('data', onData);
    child.stderr.setEncoding('utf8').on('data', onData);

    const { promise: exited, resolve: finish } = Promise.withResolvers<void>();
    this.#exits.set(id, exited);
    const started = new Promise<void>((resolve) => {
      child.once('spawn', resolve);
      child.once('error', (error) => {
        proc.status = 'failed';
        proc.error = error.message;
        finish();
        resolve();
      });
    });
    child.once('exit', (code, signal) => {
      // A process stopped through `stop` has status 'stopped' already.
      if (proc.status === 'running') {
        proc.status = 'exited';
      }
      proc.exitCode = code;
      proc.signal = signal;
      finish();
    });
    child.once('close', () => {
      proc.buffer.flush();
    });
    await started;
    return proc;
  }

  /** Stops a running process: SIGTERM to its group, SIGKILL after a grace period. */
  async stop(id: number): Promise<ManagedProcess | undefined> {
    const proc = this.#processes.get(id);
    if (!proc || proc.status !== 'running' || proc.pid === undefined) {
      return proc;
    }
    proc.status = 'stopped';
    const exited = this.#exits.get(id) ?? Promise.resolve();
    killGroup(proc.pid, 'SIGTERM');
    await Promise.race([exited, timeout(STOP_GRACE_MS)]);
    // Also reaches what the process left behind after it exited.
    killGroup(proc.pid, 'SIGKILL');
    await Promise.race([exited, timeout(KILL_WAIT_MS)]);
    return proc;
  }

  /**
   * Kills every process's group at once; for the end of the session. Groups of exited processes too: a shell that ran
   * `cmd &` exits while `cmd` keeps running in its group.
   */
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

  /** Deletes this session's log files. */
  removeLogs(): void {
    rmSync(this.#logDir, { recursive: true, force: true });
  }

  /** Appends to the log file and, when it holds twice the buffer's lines, rewrites it from the buffer. */
  #logWriter(proc: ManagedProcess): (chunk: string) => void {
    let lines = 0;
    return (chunk) => {
      appendFileSync(proc.logFile, chunk);
      lines += chunk.split('\n').length - 1;
      if (lines > 2 * proc.buffer.capacity) {
        const kept = proc.buffer.snapshot();
        // An unfinished last line stays unfinished: its end is still to come.
        const end = proc.buffer.hasPartialLine ? '' : '\n';
        writeFileSync(proc.logFile, `${kept.join('\n')}${end}`);
        lines = kept.length - (proc.buffer.hasPartialLine ? 1 : 0);
      }
    };
  }

  /** Drops the oldest finished processes beyond `keep`, so the table stays bounded. */
  #forgetFinished(keep: number): void {
    const finished = this.list().filter((p) => p.status !== 'running');
    for (const proc of finished.slice(0, Math.max(0, finished.length - keep))) {
      this.#processes.delete(proc.id);
      this.#exits.delete(proc.id);
    }
  }
}
