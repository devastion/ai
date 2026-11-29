/* oxlint-disable typescript/promise-function-async -- test doubles record into mutable arrays and are partial fakes of pi's API */
/* oxlint-disable typescript/explicit-function-return-type, typescript/explicit-module-boundary-types -- the harness wires a whole fake session; its return type is inferred and exported as `Harness` */
import { TEST_RUN_RESULT_EVENT, METRICS_EVENT } from '@devastion/pi-lib';
import { createFakePiCore, createUiRecord, recordingUi } from '@devastion/pi-lib/testing';
import type { ExecCall, Responder } from '@devastion/pi-lib/testing';
import type { ExecResult } from '@earendil-works/pi-coding-agent';

import { createTestRun } from '../src/index.ts';
import type { Deps } from '../src/index.ts';

export type FakeTool = {
  name: string;
  description: string;
  parameters: unknown;
  execute: (
    id: string,
    params: Record<string, unknown>,
    signal: AbortSignal | undefined,
    onUpdate: undefined,
    ctx: unknown,
  ) => Promise<{
    content: Array<{ type: string; text: string }>;
    details: {
      runner: string;
      roots: string[];
      summary: { failed: number; passed: number; skipped: number; durationMs: number };
      failures: Array<{ file: string; line: number | undefined; name: string; message: string }>;
      reportPaths: string[];
    };
    isError: boolean;
  }>;
};

export type HarnessOptions = {
  files?: Record<string, string>;
  bins?: string[];
  respond?: Responder;
  trusted?: boolean;
  sessionId?: string;
  globalConfigPath?: string;
  cwd?: string;
  /** Files under the reports directory: path to mtime. */
  oldReports?: Record<string, number>;
};

/** `ExecCall` widened with the `maxBuffer` option the extension passes. */
export type RunCall = ExecCall & { options?: { maxBuffer?: number } };

export const CWD = '/repo';
export const NOW = 1_800_000_000_000;

export function result(stdout = '', code = 0): ExecResult {
  return { stdout, stderr: '', code, killed: false, truncated: false };
}

/** The report path a runner command was told to write to. */
export function reportPathOf(call: ExecCall): string {
  const flag = ['--outputFile=', '--junitxml=', '--test-reporter-destination='];
  const arg = call.args.find((a) => flag.some((f) => a.startsWith(f)));
  if (arg === undefined) {
    throw new Error(`no report flag in ${call.args.join(' ')}`);
  }
  return arg.slice(arg.indexOf('=') + 1);
}

export function createHarness(options: HarnessOptions = {}) {
  const cwd = options.cwd ?? CWD;
  const files = { ...options.files };
  const bins = new Set(options.bins);
  const calls: ExecCall[] = [];
  const reports = new Map<string, string>();
  const removed: string[] = [];
  const prepared: string[] = [];
  const old = new Map(Object.entries(options.oldReports ?? {}));
  const clock = { t: NOW };
  let ids = 0;
  const ui = createUiRecord();
  const respond: Responder = options.respond ?? (() => result());

  const core = createFakePiCore<FakeTool>({
    api: {
      exec: (command: string, args: string[], opts: ExecCall['options']) => {
        const call = { command, args, options: opts };
        calls.push(call);
        return Promise.resolve(respond(call));
      },
    },
  });
  const published: Array<{ channel: string; data: unknown }> = [];
  for (const channel of [TEST_RUN_RESULT_EVENT, METRICS_EVENT]) {
    core.events.on(channel, (data) => {
      published.push({ channel, data });
    });
  }

  function dirs(): Set<string> {
    const set = new Set<string>();
    for (const path of Object.keys(files)) {
      const parts = path.split('/');
      for (let i = 1; i < parts.length; i += 1) {
        set.add(parts.slice(0, i).join('/'));
      }
    }
    return set;
  }

  const deps: Deps = {
    fs: {
      exists: (p) => p in files || bins.has(p) || dirs().has(p),
      read: (p) => files[p],
      isDirectory: (p) => dirs().has(p),
      isExecutable: (p) => bins.has(p),
    },
    env: { PATH: '/bin' },
    tmpDir: '/tmp',
    globalConfigPath: options.globalConfigPath ?? '/nonexistent/test-run.json',
    now: () => clock.t,
    randomId: () => {
      ids += 1;
      return `id${String(ids)}`;
    },
    prepareReport: (path) => {
      prepared.push(path);
      reports.delete(path);
      return Promise.resolve();
    },
    readReport: (path) => Promise.resolve(reports.get(path)),
    listReports: () => Promise.resolve([...old].map(([path, mtimeMs]) => ({ path, mtimeMs }))),
    removeReport: (path) => {
      removed.push(path);
      return Promise.resolve();
    },
  };

  function ctx(signal?: AbortSignal) {
    return {
      cwd,
      signal,
      isProjectTrusted: () => options.trusted ?? true,
      sessionManager: { getSessionId: () => options.sessionId ?? 'sess' },
      ui: recordingUi(ui),
    };
  }

  createTestRun(core.api, deps);

  return {
    core,
    calls,
    reports,
    removed,
    prepared,
    files,
    bins,
    clock,
    published,
    notifications: ui.notifications,
    start: () => core.emit('session_start', { type: 'session_start' }, ctx()),
    /** Calls the tool as pi would. */
    run: (params: Record<string, unknown> = {}, signal?: AbortSignal) => {
      const tool = core.tools.get('test_run');
      if (tool === undefined) {
        return Promise.reject(new Error('test_run is not registered'));
      }
      return tool.execute('call', params, signal, undefined, ctx(signal));
    },
    command: (args: string, signal?: AbortSignal) => core.command('test-run', args, ctx(signal)),
  };
}

export type Harness = ReturnType<typeof createHarness>;

/** A repo with vitest configured, vitest installed under node_modules/.bin, and pnpm. */
export const VITEST_REPO = {
  files: {
    '/repo/.git/HEAD': '',
    '/repo/vitest.config.ts': '',
    '/repo/pnpm-lock.yaml': '',
    '/repo/package.json': '{}',
  },
  bins: ['/repo/node_modules/.bin/vitest', '/bin/env'],
};
