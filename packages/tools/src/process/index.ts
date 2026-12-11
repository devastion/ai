// The process tool: starts, reads, lists and stops background processes, so a dev server or watcher does not block the
// turn. `start` takes a shell command and is checked by the safety gate exactly like a bash command.
import { join } from 'node:path';
import { getStateDir } from '@earendil-works/pi-coding-agent';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import type { ProcessOptions } from '../config.ts';
import { ProcessManager } from './manager.ts';
import type { ManagedProcess } from './manager.ts';

const DEFAULT_READ_LINES = 50;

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
});

export interface ProcessInfo {
  id: number;
  command: string;
  pid: number | undefined;
  status: ManagedProcess['status'];
  exitCode: number | null;
  signal: string | null;
  error?: string;
  /** Output lines produced so far, including ones no longer kept. */
  totalLines: number;
}

export interface ProcessDetails {
  action: 'start' | 'read' | 'list' | 'stop';
  process?: ProcessInfo;
  processes?: Array<ProcessInfo>;
  /** For read: the lines returned. */
  lines?: Array<string>;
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
      'Runs long-lived commands (dev servers, watchers) in the background. start returns an id at once; read shows the last lines of output (or what is new since your last read); list shows every process with its status and exit code; stop kills the process and everything it started. All processes are killed when the session ends. start is checked by the safety gate like bash.',
    promptSnippet: 'Start, read and stop background processes',
    promptGuidelines: [
      'Use process (not bash) for commands that do not exit on their own, such as dev servers and watchers; read their output to see whether they started, and stop them when done.',
    ],
    parameters,
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      const opts = options();
      switch (params.action) {
        case 'start': {
          if (params.command === undefined || params.command.trim() === '') {
            throw new Error('process: start needs a command');
          }
          const proc = await manager.start(params.command, ctx.cwd, opts);
          const view = info(proc);
          return result(
            proc.status === 'failed'
              ? `process ${proc.id}: ${statusText(view)}`
              : `process ${proc.id} started (pid ${proc.pid ?? '?'}): ${proc.command}\nRead its output with action "read" and id ${proc.id}; end it with action "stop".`,
            { action: 'start', process: view },
          );
        }
        case 'read': {
          const proc = find(params.id);
          const limit = Math.min(
            params.lines ?? DEFAULT_READ_LINES,
            opts.maxReadLines,
          );
          let available: Array<string>;
          const notes: Array<string> = [];
          if (params.sinceLastRead === true) {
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
          return result(
            [header, `$ ${proc.command}`, ...lines, ...notes].join('\n'),
            { action: 'read', process: view, lines },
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
