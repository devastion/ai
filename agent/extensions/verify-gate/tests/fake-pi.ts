/* oxlint-disable typescript/promise-function-async -- test doubles record into mutable arrays and are partial fakes of pi's API */
/* oxlint-disable typescript/explicit-function-return-type, typescript/explicit-module-boundary-types -- the harness wires a whole fake session; its return type is inferred and exported as `Harness` */
import { createFakePiCore, createUiRecord, recordingUi } from '@devastion/pi-lib/testing';
import type { ExecResult } from '@earendil-works/pi-coding-agent';

import { createVerifyGate } from '../src/index.ts';
import type { Deps } from '../src/index.ts';

const FLUSH_TURNS = 5;

export async function flush(): Promise<void> {
  for (let i = 0; i < FLUSH_TURNS; i += 1) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- each turn must complete before the next
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
  }
}

export type ExecCall = {
  command: string;
  args: string[];
  options: { cwd?: string; signal?: AbortSignal; timeout?: number } | undefined;
};

export type Responder = (call: ExecCall) => ExecResult | Promise<ExecResult>;

export function result(stdout: string, code = 0): ExecResult {
  return { stdout, stderr: '', code, killed: false, truncated: false };
}

export const PACKAGE_JSON = JSON.stringify({
  scripts: { typecheck: 'tsc', lint: 'oxlint', test: 'vitest run' },
});

export type HarnessOptions = {
  files?: Record<string, string>;
  bins?: string[];
  respond?: Responder;
  trusted?: boolean;
  globalConfigPath?: string;
  cwd?: string;
  /** Skip the default package.json. */
  empty?: boolean;
};

export type BoundaryReply = { continue?: boolean; entries?: Array<Record<string, unknown>> };

export function createHarness(options: HarnessOptions = {}) {
  const cwd = options.cwd ?? '/repo';
  const files: Record<string, string> =
    options.files ?? (options.empty === true ? {} : { [`${cwd}/package.json`]: PACKAGE_JSON });
  const bins = new Set(options.bins ?? ['/usr/bin/npm']);
  const respond: Responder = options.respond ?? (() => result(''));
  const calls: ExecCall[] = [];
  const logs = new Map<string, string>();
  const stats = new Map<string, { size: number; mtimeMs: number }>();
  const git: { status: string | undefined } = { status: undefined };
  const ui = createUiRecord();

  const core = createFakePiCore({
    api: {
      exec: (command: string, args: string[], opts: ExecCall['options']) => {
        if (command === 'git') {
          if (git.status === undefined) {
            return Promise.resolve({ ...result('', 128), stderr: 'not a git repository' });
          }
          return Promise.resolve(result(args.includes('rev-parse') ? `${cwd}\n` : git.status));
        }
        const call = { command, args, options: opts };
        calls.push(call);
        return Promise.resolve(respond(call));
      },
    },
  });

  const deps: Deps = {
    fs: {
      exists: (p) => p in files || bins.has(p),
      read: (p) => files[p],
      isExecutable: (p) => bins.has(p),
    },
    stat: (p) => stats.get(p),
    env: { PATH: '/usr/bin' },
    tmpDir: '/tmp',
    globalConfigPath: options.globalConfigPath ?? '/nonexistent/verify-gate.json',
    writeLog: (path, content) => {
      logs.set(path, content);
      return Promise.resolve();
    },
  };

  function ctx(signal?: AbortSignal) {
    return {
      cwd,
      signal,
      isProjectTrusted: () => options.trusted ?? true,
      sessionManager: { getSessionId: () => 'sess' },
      ui: recordingUi(ui),
    };
  }

  let counter = 0;
  const harness = {
    core,
    calls,
    logs,
    stats,
    git,
    files,
    bins,
    deps,
    ctx,
    notifications: ui.notifications,
    statuses: ui.statuses,
    status: () => ui.statuses.get('verify-gate'),
    start: () => core.emit('session_start', { type: 'session_start' }, ctx()),
    /** A user prompt: `before_agent_start`, then `agent_start`. */
    prompt: async () => {
      await core.emit('before_agent_start', { type: 'before_agent_start' }, ctx());
      await core.emit('agent_start', { type: 'agent_start' }, ctx());
    },
    edit: (tool = 'edit', isError = false) => {
      counter += 1;
      return core.emit(
        'tool_result',
        {
          type: 'tool_result',
          toolName: tool,
          toolCallId: `call-${counter}`,
          input: { path: 'a.ts' },
          content: [],
          isError,
        },
        ctx(),
      );
    },
    settle: async (signal?: AbortSignal, outcome = 'completed'): Promise<BoundaryReply | undefined> => {
      const reply = await core.emit(
        'agent_before_settle',
        { type: 'agent_before_settle', entries: [], continue: false, context: {}, outcome },
        ctx(signal),
      );
      return reply as BoundaryReply | undefined;
    },
    command: (args: string, signal?: AbortSignal) => core.command('verify-gate', args, ctx(signal)),
    /** The check names run so far: the last argument of `npm run -s <name>`. */
    ran: () => calls.map((c) => c.args.at(-1) ?? c.command),
  };
  return harness;
}

export type Harness = ReturnType<typeof createHarness>;

/** Replies by the last argument of the command; unknown commands pass. */
export function scripted(replies: Record<string, ExecResult>): Responder {
  return (call) => replies[call.args.at(-1) ?? call.command] ?? result('');
}

export function failing(output: string, code = 1): ExecResult {
  return { stdout: output, stderr: '', code, killed: false, truncated: false };
}

/** A harness with the extension loaded and `session_start` delivered. */
export async function started(options: HarnessOptions = {}): Promise<Harness> {
  const h = createHarness(options);
  createVerifyGate(h.core.api, h.deps);
  await h.start();
  return h;
}

/** The text of the last entry that a gate continuation appended. */
export function messageOf(reply: BoundaryReply | undefined): string {
  const entry = reply?.entries?.at(-1);
  return typeof entry?.['content'] === 'string' ? entry['content'] : '';
}

/** A check that never ends by itself: it is killed when the signal aborts, as `pi.exec` does. */
export function hangUntilAbort(call: ExecCall): Promise<ExecResult> {
  return new Promise((resolve) => {
    call.options?.signal?.addEventListener('abort', () => {
      resolve({ stdout: '', stderr: '', code: 1, killed: true, truncated: false });
    });
  });
}
