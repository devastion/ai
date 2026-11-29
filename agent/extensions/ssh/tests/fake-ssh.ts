/* oxlint-disable typescript/prefer-readonly-parameter-types, typescript/no-unsafe-type-assertion, max-statements, no-param-reassign, func-style, unicorn/prefer-event-target, unicorn/no-null, strict-void-return, typescript/strict-void-return -- the fake records into mutable objects and is a partial stand-in for ChildProcess, which is an EventEmitter that reports a null exit code for a signal */
import type { ChildProcess, SpawnOptions } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';

import type { SpawnFn } from '../src/transport.ts';

export type Reply = {
  stdout?: string;
  stderr?: string;
  code?: number;
  /** Never answers; the child ends only when it is killed. */
  hang?: boolean;
};

export type Call = {
  command: string;
  args: string[];
  /** The script given to `sh -c`, unquoted; empty for `-O exit`. */
  script: string;
  stdin: Buffer;
  killed: boolean;
};

export type Responder = (call: Call) => Reply;

/** Reverses POSIX single-quote escaping of `sh -c '<script>'`. */
export function scriptOf(args: readonly string[]): string {
  const last = args.at(-1) ?? '';
  if (!last.startsWith("sh -c '")) {
    return '';
  }
  return last.slice("sh -c '".length, -1).replaceAll(String.raw`'\''`, "'");
}

function startChild(call: Call, respond: Responder, piped: boolean): ChildProcess {
  const child = new EventEmitter() as EventEmitter & Record<string, unknown>;
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const stdin = new PassThrough();
  const chunks: Buffer[] = [];
  let ended = false;
  const end = (code: number | null, signal: NodeJS.Signals | null): void => {
    if (!ended) {
      ended = true;
      stdout.end();
      stderr.end();
      setImmediate(() => child.emit('close', code, signal));
    }
  };
  stdin.on('data', (chunk: Buffer) => chunks.push(chunk));
  const answer = (): void => {
    call.stdin = Buffer.concat(chunks);
    const reply = respond(call);
    if (reply.hang === true) {
      return;
    }
    stdout.write(reply.stdout ?? '');
    stderr.write(reply.stderr ?? '');
    end(reply.code ?? 0, null);
  };
  if (piped) {
    stdin.on('end', answer);
  } else {
    setImmediate(answer);
  }
  child['stdout'] = stdout;
  child['stderr'] = stderr;
  child['stdin'] = stdin;
  child['kill'] = (): boolean => {
    call.killed = true;
    end(null, 'SIGTERM');
    return true;
  };
  return child as unknown as ChildProcess;
}

/** A `spawn` that never runs ssh: `respond` answers each call. */
export function createFakeSpawn(respond: Responder): { spawn: SpawnFn; calls: Call[] } {
  const calls: Call[] = [];
  const spawn: SpawnFn = (command: string, args: readonly string[], options: SpawnOptions) => {
    const call: Call = {
      command,
      args: [...args],
      script: scriptOf(args),
      stdin: Buffer.alloc(0),
      killed: false,
    };
    calls.push(call);
    return startChild(call, respond, options.stdio !== 'ignore');
  };
  return { spawn, calls };
}

export const PROBE_OK = `pi-ssh-cwd:/srv/app\npi-ssh-os:Linux\n${[
  'base64',
  'test',
  'mkdir',
  'mv',
  'cat',
  'file',
  'rg',
  'find',
  'ls',
]
  .map((tool) => `pi-ssh-tool:${tool}\n`)
  .join('')}`;

/** Lets pending I/O callbacks and timers run. */
export async function tick(ms = 0): Promise<void> {
  await sleep(ms);
}
