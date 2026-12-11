import { join } from 'node:path';
import { getStateDir } from '@earendil-works/pi-coding-agent';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import type { ProcessOptions } from '../config.ts';
import { ProcessManager } from './manager.ts';
import type { ManagedProcess, WaitOutcome } from './manager.ts';

const DEFAULT_READ_LINES = 50;
const DEFAULT_WAIT_SECONDS = 30;

const parameters = Type.Object({
  action: Type.Union(
    [
      Type.Literal('start'),
      Type.Literal('read'),
      Type.Literal('list'),
      Type.Literal('stop'),
    ],
    {
      description:
        'start: run a command in the background and get its id; read: its recent output; list: every process with status and exit code; stop: kill it and what it started.',
    },
  ),
  command: Type.Optional(
    Type.String({
      description:
        'For start: the shell command, interpreted by the shell like a bash command.',
    }),
  ),
  id: Type.Optional(
    Type.Integer({ description: 'For read and stop: the process id.' }),
  ),
  lines: Type.Optional(
    Type.Integer({
      minimum: 1,
      description: `For read: the last N lines (default ${DEFAULT_READ_LINES}).`,
    }),
  ),
  sinceLastRead: Type.Optional(
    Type.Boolean({
      description:
        'For read: only the output since your last read of this process (the first read returns everything kept).',
    }),
  ),
  waitFor: Type.Optional(
    Type.String({
      minLength: 1,
      description:
        'For start and read: a regular expression; wait until an output line after your last read matches it (such as "ready|listening on"), the process ends, or timeoutSeconds pass, then return the output.',
    }),
  ),
  timeoutSeconds: Type.Optional(
    Type.Integer({
      minimum: 1,
      description: `For waitFor: how long to wait (default ${DEFAULT_WAIT_SECONDS}).`,
    }),
  ),
});

export interface ProcessInfo {
  id: number;
  command: string;
  pid: number | undefined;
  status: ManagedProcess['status'];
  exitCode: number | null;
  signal: string | null;
  error?: string;
  totalLines: number;
}

export interface ProcessDetails {
  action: 'start' | 'read' | 'list' | 'stop';
  process?: ProcessInfo;
  processes?: Array<ProcessInfo>;
  lines?: Array<string>;
  wait?: WaitOutcome;
}

function info(proc: ManagedProcess): ProcessInfo {
  return {
    id: proc.id,
    command: proc.command,
    pid: proc.pid,
    status: proc.status,
    exitCode: proc.exitCode,
    signal: proc.signal,
    ...(proc.error !== undefined && { error: proc.error }),
    totalLines: proc.buffer.completed,
  };
}

function statusText(proc: ProcessInfo): string {
  switch (proc.status) {
    case 'running':
      return `running (pid ${proc.pid ?? '?'})`;
    case 'failed':
      return `failed to start: ${proc.error ?? 'unknown error'}`;
    default: {
      const how =
        proc.signal === null
          ? `exit code ${proc.exitCode ?? '?'}`
          : `signal ${proc.signal}`;
      return `${proc.status} (${how})`;
    }
  }
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

function pattern(source: string): RegExp {
  try {
    return new RegExp(source);
  } catch (error) {
    throw new Error(
      `process: waitFor is not a valid regular expression: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
}

function waitText(
  outcome: WaitOutcome,
  source: string,
  seconds: number,
): string {
  switch (outcome.kind) {
    case 'matched':
      return `waitFor /${source}/ matched line ${outcome.lineNumber}: ${outcome.line}`;
    case 'exited':
      return `waitFor /${source}/: the process ended before any line matched`;
    case 'timeout':
      return `waitFor /${source}/: no line matched within ${seconds}s; the process keeps running`;
    case 'aborted':
      return `waitFor /${source}/: aborted before any line matched`;
  }
}

interface ReadView {
  text: string;
  lines: Array<string>;
}

function readOutput(
  proc: ManagedProcess,
  opts: ProcessOptions,
  requested: number | undefined,
  sinceLastRead: boolean,
): ReadView {
  const limit = Math.min(requested ?? DEFAULT_READ_LINES, opts.maxReadLines);
  let available: Array<string>;
  const notes: Array<string> = [];
  if (sinceLastRead) {
    const since = proc.buffer.since(proc.readCursor);
    proc.readCursor = since.next;
    available = since.lines;
    if (since.dropped > 0) {
      notes.push(
        `[${plural(since.dropped, 'line')} since your last read were dropped from the buffer (it keeps ${opts.bufferLines}); the log file holds the same lines: ${proc.logFile}]`,
      );
    }
  } else {
    available = proc.buffer.snapshot();
    proc.readCursor = proc.buffer.completed;
  }
  const lines = available.slice(-limit);
  if (available.length > limit) {
    notes.unshift(
      `[truncated: showing the last ${limit} of ${available.length} lines; read with more lines (up to ${opts.maxReadLines}) for more]`,
    );
  }
  const view = info(proc);
  const header = `process ${proc.id}: ${statusText(view)}, ${plural(view.totalLines, 'line')} of output so far, showing ${lines.length}`;
  return {
    text: [header, `$ ${proc.command}`, ...lines, ...notes].join('\n'),
    lines,
  };
}

interface TextContent {
  type: 'text';
  text: string;
}

function result(text: string, details: ProcessDetails) {
  return {
    content: [{ type: 'text', text } satisfies TextContent],
    details,
  };
}

export function registerProcess(
  pi: ExtensionAPI,
  options: () => ProcessOptions,
): void {
  const manager = new ProcessManager(
    join(
      getStateDir(),
      'extensions',
      'tools',
      'processes',
      `${process.pid}-${Date.now()}`,
    ),
  );
  pi.on('session_shutdown', () => {
    manager.killAll();
    manager.removeLogs();
  });

  const find = (id: number | undefined): ManagedProcess => {
    if (id === undefined) {
      throw new Error('process: this action needs an id');
    }
    const proc = manager.get(id);
    if (!proc) {
      throw new Error(
        `process: no process ${id} (process list shows the known ones)`,
      );
    }
    return proc;
  };

  pi.registerTool({
    name: 'process',
    label: 'Process',
    description:
      'Runs long-lived commands (dev servers, watchers) in the background. start returns an id at once, or with waitFor once a line matches; read shows the last lines of output (or what is new since your last read); list shows every process with its status and exit code; stop kills the process and everything it started. All processes are killed when the session ends. start is checked by the safety gate like bash.',
    promptSnippet: 'Start, read and stop background processes',
    promptGuidelines: [
      'Use process (not bash) for commands that do not exit on their own, such as dev servers and watchers; pass waitFor with a pattern for the ready message instead of polling read, and stop them when done.',
    ],
    parameters,
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      const opts = options();
      const waitIfAsked = async (
        proc: ManagedProcess,
        from: number,
        compiled?: RegExp,
      ): Promise<{ outcome: WaitOutcome; text: string } | undefined> => {
        if (params.waitFor === undefined) {
          return undefined;
        }
        const regex = compiled ?? pattern(params.waitFor);
        const seconds = Math.min(
          params.timeoutSeconds ?? DEFAULT_WAIT_SECONDS,
          opts.maxWaitSeconds,
        );
        const outcome = await manager.waitFor(
          proc,
          regex,
          from,
          seconds * 1000,
          signal,
        );
        return { outcome, text: waitText(outcome, params.waitFor, seconds) };
      };
      switch (params.action) {
        case 'start': {
          if (params.command === undefined || params.command.trim() === '') {
            throw new Error('process: start needs a command');
          }
          const regex =
            params.waitFor === undefined ? undefined : pattern(params.waitFor);
          const proc = await manager.start(params.command, ctx.cwd, opts);
          if (proc.status === 'failed') {
            const view = info(proc);
            return result(`process ${proc.id}: ${statusText(view)}`, {
              action: 'start',
              process: view,
            });
          }
          const started = `process ${proc.id} started (pid ${proc.pid ?? '?'}): ${proc.command}\nRead its output with action "read" and id ${proc.id}; end it with action "stop".`;
          const wait = await waitIfAsked(proc, 0, regex);
          if (wait === undefined) {
            return result(started, { action: 'start', process: info(proc) });
          }
          const view = readOutput(proc, opts, params.lines, true);
          return result(`${started}\n${wait.text}\n${view.text}`, {
            action: 'start',
            process: info(proc),
            lines: view.lines,
            wait: wait.outcome,
          });
        }
        case 'read': {
          const proc = find(params.id);
          const wait = await waitIfAsked(proc, proc.readCursor);
          const view = readOutput(
            proc,
            opts,
            params.lines,
            params.sinceLastRead === true,
          );
          return result(
            wait === undefined ? view.text : `${wait.text}\n${view.text}`,
            {
              action: 'read',
              process: info(proc),
              lines: view.lines,
              ...(wait && { wait: wait.outcome }),
            },
          );
        }
        case 'list': {
          const all = manager.list().map(info);
          const running = all.filter((p) => p.status === 'running').length;
          const text =
            all.length === 0
              ? 'process: none started'
              : [
                  `process: ${running} running, ${all.length - running} finished`,
                  ...all.map((p) => `${p.id} ${statusText(p)} ${p.command}`),
                ].join('\n');
          return result(text, { action: 'list', processes: all });
        }
        case 'stop': {
          const proc = find(params.id);
          const wasRunning = proc.status === 'running';
          await manager.stop(proc.id);
          const view = info(proc);
          return result(
            wasRunning
              ? `process ${proc.id} stopped: ${statusText(view)}`
              : `process ${proc.id} was not running: ${statusText(view)}`,
            { action: 'stop', process: view },
          );
        }
      }
    },
  });
}
