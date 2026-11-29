import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  GUARD_SUPPORT_EVENT,
  GUARD_SUPPORT_REQUEST_EVENT,
  SSH_STATUS_EVENT,
  SSH_STATUS_REQUEST_EVENT,
} from '@devastion/pi-lib';
import { createFakePiCore, createUiRecord, recordingUi } from '@devastion/pi-lib/testing';
import type { UiRecord } from '@devastion/pi-lib/testing';

import { loadConfig } from '../src/config.ts';
import { realDeps } from '../src/deps.ts';
import type { Deps } from '../src/deps.ts';
import { createProcessExtension } from '../src/index.ts';
import type { ProcessLike } from '../src/lifecycle.ts';

export type Sent = { message: { customType: string; content: string }; options: unknown };

export type ToolResult = { content: Array<{ type: string; text: string }>; isError: boolean };

type Tool = {
  name: string;
  description: string;
  defaultActive: boolean;
  execute: (
    id: string,
    params: unknown,
    signal: AbortSignal | undefined,
    onUpdate: undefined,
    ctx: unknown,
  ) => Promise<ToolResult>;
};

/** A process object that records listeners instead of touching the real one. */
export function fakeProc(): ProcessLike & {
  listeners: Map<string, Array<() => void>>;
  kills: string[];
} {
  const listeners = new Map<string, Array<() => void>>();
  const kills: string[] = [];
  return {
    pid: 4242,
    listeners,
    kills,
    on: (event, listener) => {
      listeners.set(event, [...(listeners.get(event) ?? []), listener]);
    },
    off: (event, listener) => {
      listeners.set(
        event,
        (listeners.get(event) ?? []).filter((item) => item !== listener),
      );
    },
    listenerCount: (event) => listeners.get(event)?.length ?? 0,
    kill: (_pid, signal) => {
      kills.push(signal);
    },
  };
}

// oxlint-disable-next-line unicorn/no-null -- the wire format uses null for "none"
const NO_SSH = null;

export type SetupOptions = {
  guard?: boolean;
  ssh?: { path: string };
  config?: string;
  idle?: boolean;
};

export type Fixture = {
  dir: string;
  core: ReturnType<typeof createFakePiCore<Tool>>;
  ctx: Record<string, unknown>;
  ui: UiRecord;
  sent: Sent[];
  proc: ReturnType<typeof fakeProc>;
  state: { idle: boolean };
  start: (reason?: string) => Promise<void>;
  run: (params: Record<string, unknown>, signal?: AbortSignal) => Promise<ToolResult>;
  cleanup: () => Promise<void>;
};

export async function setup(options: SetupOptions = {}): Promise<Fixture> {
  const dir = await mkdtemp(join(tmpdir(), 'process-index-'));
  const configFile = join(dir, 'process.json');
  if (options.config !== undefined) {
    await writeFile(configFile, options.config);
  }
  const ui: UiRecord = createUiRecord();
  const sent: Sent[] = [];
  const core = createFakePiCore<Tool>({
    api: {
      sendMessage: (message: Sent['message'], sendOptions: unknown) => {
        sent.push({ message, options: sendOptions });
      },
    },
  });
  core.events.on(GUARD_SUPPORT_REQUEST_EVENT, () => {
    if (options.guard !== false) {
      core.events.emit(GUARD_SUPPORT_EVENT, { shellTools: ['process'] });
    }
  });
  core.events.on(SSH_STATUS_REQUEST_EVENT, () => {
    core.events.emit(SSH_STATUS_EVENT, {
      active: options.ssh === undefined ? NO_SSH : { path: options.ssh.path },
    });
  });
  const proc = fakeProc();
  const deps: Deps = {
    ...realDeps(),
    tmpDir: join(dir, 'tmp'),
    loadConfig: async () => {
      const loaded = await loadConfig(configFile);
      return loaded;
    },
    proc,
    shutdownGraceMs: 200,
  };
  createProcessExtension(deps)(core.api);
  const state = { idle: options.idle ?? true };
  const ctx = {
    cwd: dir,
    hasUI: true,
    isIdle: () => state.idle,
    sessionManager: { getSessionId: () => 'sess' },
    ui: recordingUi(ui),
  };
  async function start(reason = 'startup'): Promise<void> {
    await core.emit('session_start', { type: 'session_start', reason }, ctx);
  }
  async function run(params: Record<string, unknown>, signal?: AbortSignal): Promise<ToolResult> {
    const tool = core.tools.get('process');
    if (tool === undefined) {
      throw new Error('process tool is not registered');
    }
    const result = await tool.execute('call', params, signal, undefined, ctx);
    return result;
  }
  async function cleanup(): Promise<void> {
    await core.emit('session_shutdown', { type: 'session_shutdown', reason: 'quit' }, ctx);
    await rm(dir, { recursive: true, force: true });
  }
  return { dir, core, ctx, ui, sent, proc, state, start, run, cleanup };
}
