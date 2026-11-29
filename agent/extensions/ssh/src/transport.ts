/* oxlint-disable typescript/prefer-readonly-parameter-types -- child processes, streams and buffers are mutable platform types */
import { spawn } from 'node:child_process';
import type { ChildProcess, SpawnOptions } from 'node:child_process';
import { chmodSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { SshConfig } from './config.ts';
import { Execution } from './process.ts';
import type { ExecOptions, ExecResult } from './process.ts';
import { quote } from './quote.ts';
import { StreamRun } from './stream.ts';
import { sshDestination } from './target.ts';

export { MS_PER_SECOND } from './process.ts';
export type { ExecOptions, ExecResult } from './process.ts';
export { TimeoutError } from './errors.ts';

export type SpawnFn = (
  command: string,
  args: readonly string[],
  options: SpawnOptions,
) => ChildProcess;

export function realSpawn(
  command: string,
  args: readonly string[],
  options: SpawnOptions,
): ChildProcess {
  return spawn(command, [...args], options);
}

/** `ssh` exits with 255 when the connection itself failed. */
const SSH_FAILURE = 255;
const SOCKET_LIMIT = 100;
const HASH_LENGTH = 40;
const TEMP_SUFFIX = 17;
const OWNER_ONLY = 0o700;
const MAX_CONTROL_DIR_BYTES = SOCKET_LIMIT - '/pi-ssh-'.length - HASH_LENGTH - TEMP_SUFFIX;

export type TransportOptions = {
  readonly host: string;
  /** The target as the user typed it, for the reconnect hint. */
  readonly target: string;
  readonly config: SshConfig;
  readonly controlDir: string;
  readonly spawn: SpawnFn;
};

/**
 * A per-user directory under the temp dir, or under `/tmp` when the temp dir is too long:
 * `%C` expands to 40 hex characters, ssh adds 17 while it creates the socket, and sockets must stay under 104 bytes.
 */
export function controlDirPath(
  base: string = tmpdir(),
  uid: number = process.getuid?.() ?? 0,
): string {
  const name = `pi-ssh-${String(uid)}`;
  const preferred = join(base, name);
  return Buffer.byteLength(preferred) <= MAX_CONTROL_DIR_BYTES ? preferred : join('/tmp', name);
}

/** Creates the control-socket directory with mode 0700. */
export function ensureControlDir(path: string = controlDirPath()): string {
  // oxlint-disable-next-line node/no-sync -- runs once per connect, before any ssh process starts
  mkdirSync(path, { recursive: true, mode: OWNER_ONLY });
  // oxlint-disable-next-line node/no-sync -- mkdir's mode is masked by the umask and ignored for an existing directory
  chmodSync(path, OWNER_ONLY);
  return path;
}

function option(value: string): string[] {
  return ['-o', value];
}

function firstLine(text: string): string {
  return text.trim().split('\n')[0] ?? '';
}

type Attempt = { readonly failed: boolean; readonly stderr: string };

/** Wraps `onData` so the caller can tell whether any output arrived. */
function trackOutput(options: ExecOptions): { options: ExecOptions; streamed: () => boolean } {
  const { onData } = options;
  let seen = false;
  if (onData === undefined) {
    return { options, streamed: () => false };
  }
  const wrapped: ExecOptions = {
    ...options,
    onData: (data) => {
      seen = true;
      onData(data);
    },
  };
  return { options: wrapped, streamed: () => seen };
}

/** Resolves when the child ends, whether it ran or failed to start. */
async function exited(child: ChildProcess): Promise<void> {
  const closed = Promise.withResolvers<boolean>();
  child.on('error', () => {
    closed.resolve(false);
  });
  child.on('close', () => {
    closed.resolve(true);
  });
  await closed.promise;
}

export class Transport {
  public readonly host: string;
  private readonly options: TransportOptions;

  public constructor(options: TransportOptions) {
    this.host = options.host;
    this.options = options;
  }

  private controlPath(): string {
    return join(this.options.controlDir, 'pi-ssh-%C');
  }

  /** The options every ssh invocation shares (spec §4.1). */
  public baseArgs(): string[] {
    const { config } = this.options;
    return [
      ...option('BatchMode=yes'),
      ...option(`ConnectTimeout=${String(config.connectTimeoutSec)}`),
      ...option('ControlMaster=auto'),
      ...option(`ControlPath=${this.controlPath()}`),
      ...option(`ControlPersist=${String(config.controlPersistSec)}`),
      ...option('ServerAliveInterval=15'),
      ...option('ServerAliveCountMax=3'),
      '-a',
      '-x',
      '-T',
      ...config.extraSshArgs,
    ];
  }

  public commandArgs(script: string): string[] {
    return [...this.baseArgs(), sshDestination(this.host), '--', `sh -c ${quote(script)}`];
  }

  private start(script: string): ChildProcess {
    return this.options.spawn('ssh', this.commandArgs(script), { stdio: ['pipe', 'pipe', 'pipe'] });
  }

  /** Runs one script over ssh without retrying. Rejects on abort, timeout or a spawn error. */
  public async exec(script: string, options: ExecOptions = {}): Promise<ExecResult> {
    if (options.signal?.aborted === true) {
      throw new Error('aborted');
    }
    const result = await new Execution(this.start(script), options).result;
    return result;
  }

  public lostError(stderr: string): Error {
    return new Error(
      `ssh: connection to ${this.host} lost (${firstLine(stderr)}). Run /ssh connect ${this.options.target} to reconnect, or /ssh disconnect to work locally.`,
    );
  }

  /**
   * Runs a script; exit code 255 is a transport failure and is retried once.
   * With `onData`, a retry only happens when nothing was streamed yet, so a command does not run twice after it produced output.
   */
  public async run(script: string, options: ExecOptions = {}): Promise<ExecResult> {
    const tracked = trackOutput(options);
    let result = await this.exec(script, tracked.options);
    if (result.code === SSH_FAILURE && !tracked.streamed()) {
      result = await this.exec(script, tracked.options);
    }
    if (result.code === SSH_FAILURE && !tracked.streamed()) {
      throw this.lostError(result.stderr);
    }
    return result;
  }

  /** Streams stdout of a script. A transport failure before the first chunk is retried once. */
  public async *stream(
    script: string,
    options: { readonly signal?: AbortSignal | undefined } = {},
  ): AsyncGenerator<Uint8Array> {
    const first = yield* this.streamAttempt(script, options.signal);
    if (first.failed) {
      const second = yield* this.streamAttempt(script, options.signal);
      if (second.failed) {
        throw this.lostError(second.stderr);
      }
    }
  }

  /** Yields the chunks of one attempt; `failed` means the transport failed before any output. */
  private async *streamAttempt(
    script: string,
    signal: AbortSignal | undefined,
  ): AsyncGenerator<Uint8Array, Attempt> {
    if (signal?.aborted === true) {
      throw new Error('aborted');
    }
    const run = new StreamRun(this.start(script), signal);
    try {
      yield* run.chunks();
      const code = await run.closed;
      run.markFinished();
      return this.judge(run, code);
    } finally {
      run.dispose();
    }
  }

  private judge(run: StreamRun, code: number | null): Attempt {
    run.throwIfInterrupted();
    if (code === 0) {
      return { failed: false, stderr: '' };
    }
    if (code !== SSH_FAILURE) {
      throw new Error(`ssh: command failed (${String(code)}): ${firstLine(run.stderr)}`);
    }
    if (run.yielded) {
      throw this.lostError(run.stderr);
    }
    return { failed: true, stderr: run.stderr };
  }

  /** Closes the multiplexed master connection. Errors are ignored. */
  public async close(): Promise<void> {
    const args = [
      '-O',
      'exit',
      ...option(`ControlPath=${this.controlPath()}`),
      ...this.options.config.extraSshArgs,
      sshDestination(this.host),
    ];
    await exited(this.options.spawn('ssh', args, { stdio: 'ignore' }));
  }
}
