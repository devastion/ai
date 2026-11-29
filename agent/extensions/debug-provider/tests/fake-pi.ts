/* oxlint-disable unicorn/no-null -- the summary uses null for absent values */
/* oxlint-disable typescript/explicit-function-return-type, typescript/explicit-module-boundary-types -- the harness wires a whole fake session; its return type is inferred */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createFakePiCore, createUiRecord, recordingUi } from '@devastion/pi-lib/testing';

import { DEFAULT_CONFIG } from '../src/config.ts';
import type { Config } from '../src/config.ts';
import { createDebugProvider } from '../src/index.ts';
import type { Deps } from '../src/index.ts';
import { realFs } from '../src/store.ts';
import type { StoreFs } from '../src/store.ts';

export type HarnessOptions = {
  config?: Partial<Config>;
  fs?: StoreFs;
  flag?: boolean;
  sessionId?: string;
  dir?: string;
};

export type Renderer = (entry: unknown, options: unknown, theme: unknown) => unknown;

export const theme = {
  fg: (color: string, text: string) => `<${color}>${text}</${color}>`,
  bg: (_color: string, text: string) => text,
};

/** A complete capture summary as stored in an entry. */
export function summaryData(n: number): Record<string, unknown> {
  return {
    n,
    provider: 'p',
    api: 'a',
    model: 'm',
    events: 1,
    truncated: false,
    ttftMs: 1,
    durationMs: 2,
    outputTokensPerSec: null,
    usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost: 0 },
    cacheHitRate: null,
    stopReason: 'stop',
    toolCalls: [],
    error: null,
    file: null,
    requestFile: null,
  };
}

export function assistantMessage(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    role: 'assistant',
    provider: 'anthropic',
    api: 'anthropic-messages',
    model: 'claude-x',
    content: [
      { type: 'text', text: 'SECRET REPLY TEXT' },
      { type: 'toolCall', id: 't1', name: 'read', arguments: { path: 'SECRET_ARG' } },
    ],
    usage: { input: 100, output: 50, cacheRead: 0, cacheWrite: 0, totalTokens: 150, cost: { total: 0.01 } },
    stopReason: 'stop',
    timestamp: 0,
    ...overrides,
  };
}

export function createHarness(options: HarnessOptions = {}) {
  const base = mkdtempSync(join(tmpdir(), 'debug-provider-'));
  const dir = options.dir ?? join(base, 'debug-provider');
  const ui = createUiRecord();
  const clock = { now: 1_700_000_000_000 };
  const renderers = new Map<string, Renderer>();
  const core = createFakePiCore({
    api: {
      registerFlag: (name: string, flag: { default?: boolean }) => {
        if (!core.flags.has(name) && flag.default !== undefined) {
          core.flags.set(name, flag.default);
        }
      },
      registerEntryRenderer: (type: string, renderer: Renderer) => {
        renderers.set(type, renderer);
      },
    },
  });
  if (options.flag === true) {
    core.flags.set('debug-provider', true);
  }
  const deps: Deps = {
    dir: () => dir,
    fs: options.fs ?? realFs,
    now: () => clock.now,
    loadConfig: async () => {
      await Promise.resolve();
      return { config: { ...DEFAULT_CONFIG, ...options.config }, warnings: [] };
    },
  };
  createDebugProvider(core.api, deps);
  /** Entries on branches other than the current one: visible to `getEntries` only. */
  const otherBranches: Array<{ type: string; data: unknown }> = [];
  const ctx = {
    cwd: '/work/proj',
    hasUI: true,
    sessionManager: {
      getSessionId: () => options.sessionId ?? 'sess-1',
      getEntries: () =>
        [...core.entries, ...otherBranches].map((entry) => ({
          type: 'custom',
          customType: entry.type,
          data: entry.data,
        })),
      getBranch: () => core.entries.map((entry) => ({ type: 'custom', customType: entry.type, data: entry.data })),
    },
    ui: recordingUi(ui),
  };
  async function emit(name: string, event: Record<string, unknown> = {}): Promise<unknown> {
    const result = await core.emit(name, { type: name, ...event }, ctx);
    return result;
  }
  const streamEvent = { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-x' };
  return {
    core,
    ctx,
    dir,
    clock,
    renderers,
    notifications: ui.notifications,
    statuses: ui.statuses,
    emit,
    advance: (ms: number): void => {
      clock.now += ms;
    },
    command: async (args: string) => {
      await core.command('debug-provider', args, ctx);
    },
    request: async (payload: unknown) => {
      await emit('before_provider_request', { payload });
    },
    stream: async (data: unknown) => {
      await emit('provider_stream_event', { ...streamEvent, data });
    },
    end: async (overrides: Record<string, unknown> = {}) => {
      await emit('message_end', { message: assistantMessage(overrides) });
    },
    otherBranches,
    captures: () => core.entries.filter((entry) => entry.type === 'debug-provider:capture'),
  };
}
