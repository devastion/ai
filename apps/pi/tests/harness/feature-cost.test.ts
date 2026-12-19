import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { TelemetryStore } from '@devastion/telemetry/store';
import { afterEach, beforeEach, expect, test } from 'vitest';

import { FeatureStore, spendByStage } from '../../lib/feature-store.ts';

let directory: string;
let previous: string | undefined;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'feature-cost-'));
  previous = process.env.XDG_DATA_HOME;
  process.env.XDG_DATA_HOME = directory;
});

afterEach(() => {
  if (previous === undefined) {
    delete process.env.XDG_DATA_HOME;
  } else {
    process.env.XDG_DATA_HOME = previous;
  }
  rmSync(directory, { recursive: true, force: true });
});

const base = {
  label: undefined,
  outcome: 'ok',
  durationMs: 1,
  tokens: undefined,
  failureCategory: undefined,
  cwd: '/repo',
} as const;

test('counts only model and subagent spend in one session inside a window', () => {
  const store = new TelemetryStore();
  store.record({
    ...base,
    operation: 'model.request',
    details: { cost: 0.5 },
    sessionId: 's1',
    timestamp: 150,
  });
  store.record({
    ...base,
    operation: 'tool',
    details: { cost: 9 },
    sessionId: 's1',
    timestamp: 150,
  });
  store.record({
    ...base,
    operation: 'subagent',
    details: { cost: 0.25 },
    sessionId: 's1',
    timestamp: 180,
  });
  store.record({
    ...base,
    operation: 'model.request',
    details: { cost: 4 },
    sessionId: 's1',
    timestamp: 900,
  });
  store.record({
    ...base,
    operation: 'model.request',
    details: { cost: 3 },
    sessionId: 's2',
    timestamp: 150,
  });
  expect(store.spendBetween('s1', 100, 200)).toEqual({ cost: 0.75, tokens: 0 });
  store.close();
});

test('shows cost n/a in the list when the telemetry store is disabled', async () => {
  const { default: feature } = await import('../../extensions/feature.ts');
  const seed = new FeatureStore();
  seed.create({ cwd: '/repo', idea: 'Budget', stage: 'idea', sessionId: null });
  seed.close();
  const picks: Array<Array<string>> = [];
  const handlers = new Map<string, (args: string, ctx: unknown) => unknown>();
  const ctx = {
    mode: 'rpc',
    hasUI: true,
    cwd: '/repo',
    isIdle: () => true,
    hasPendingMessages: () => false,
    sessionManager: { getSessionId: () => 'session-x' },
    ui: {
      notify() {},
      setStatus() {},
      setWidget() {},
      select: async (_title: string, labels: Array<string>) => {
        picks.push(labels);
        return undefined;
      },
    },
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  feature({
    on() {
      return () => {};
    },
    registerCommand(
      name: string,
      options: { handler: (args: string, c: unknown) => unknown },
    ) {
      handlers.set(name, options.handler);
    },
    registerShortcut() {},
    events: { emit() {}, on: () => () => {} },
    getAllTools: () => [],
    sendUserMessage() {},
  } as never);
  process.env.PI_TELEMETRY_STORE = '0';
  try {
    await handlers.get('feature')?.('list', ctx);
  } finally {
    delete process.env.PI_TELEMETRY_STORE;
  }
  expect(picks[0]?.[0]).toMatch(/Budget · idea · active · cost n\/a$/u);
});

test('groups stage runs by stage in first-seen order and counts open runs to now', () => {
  const runs = [
    { id: 1, stage: 'idea', sessionId: 's1', startedAt: 0, endedAt: 10 },
    { id: 2, stage: 'specs', sessionId: 's1', startedAt: 10, endedAt: null },
    { id: 3, stage: 'idea', sessionId: 's2', startedAt: 20, endedAt: 30 },
  ];
  const seen: Array<{ sessionId: string; since: number; until: number }> = [];
  const rows = spendByStage(
    runs,
    (window) => {
      seen.push(window);
      return { cost: 1, tokens: 2 };
    },
    50,
  );
  expect(rows).toEqual([
    { stage: 'idea', spend: { cost: 2, tokens: 4 } },
    { stage: 'specs', spend: { cost: 1, tokens: 2 } },
  ]);
  expect(seen[1]).toEqual({ sessionId: 's1', since: 10, until: 50 });
});
