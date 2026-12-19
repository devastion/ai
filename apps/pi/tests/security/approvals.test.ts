import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  createEventBus,
  DefaultResourceLoader,
  SettingsManager,
} from '@earendil-works/pi-coding-agent';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import permissions from '../../extensions/permissions.ts';
import sandbox from '../../extensions/sandbox/index.ts';
import { sandboxQuery, sandboxSetMode } from '../../lib/events.ts';
import { skipEligibleApprovals, yoloQuery } from '../../lib/permissions.ts';

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(process.stderr, 'write').mockReturnValue(true);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const ask = { action: 'ask', reason: 'x' } as const;
const block = { action: 'block', reason: 'x' } as const;

test('approval exemptions follow the level and never cover hard denials', () => {
  // Positive controls: each level skips what it documents.
  expect(skipEligibleApprovals(undefined, 'edit', 'edits')).toBe(true);
  expect(skipEligibleApprovals(ask, 'bash', 'all', undefined, 'off')).toBe(
    true,
  );
  expect(skipEligibleApprovals(ask, 'bash', 'full', undefined, 'off')).toBe(
    true,
  );
  expect(
    skipEligibleApprovals(ask, 'bash', 'sandbox', undefined, 'workspace'),
  ).toBe(true);
  // Negative controls.
  expect(
    skipEligibleApprovals(ask, 'bash', 'edits', undefined, 'workspace'),
  ).toBe(false);
  expect(skipEligibleApprovals(ask, 'bash', 'sandbox', undefined, 'off')).toBe(
    false,
  );
  expect(
    skipEligibleApprovals(ask, 'bash', 'off', undefined, 'workspace'),
  ).toBe(false);
  expect(skipEligibleApprovals(ask, 'edit', 'all')).toBe(false);
  expect(skipEligibleApprovals(block, 'bash', 'all', undefined, 'off')).toBe(
    false,
  );
  expect(
    skipEligibleApprovals(ask, 'bash', 'all', { cwd: '/', home: '/' }, 'off'),
  ).toBe(false);
});

async function load(
  cleanup: (fn: () => void) => void,
  flags: Record<string, string> = {},
) {
  const cwd = mkdtempSync(join(tmpdir(), 'pi-approvals-'));
  cleanup(() => rmSync(cwd, { force: true, recursive: true }));
  const events = createEventBus();
  const loader = new DefaultResourceLoader({
    cwd,
    agentDir: join(cwd, 'agent'),
    eventBus: events,
    settingsManager: SettingsManager.inMemory(),
    extensionFactories: [permissions, sandbox],
  });
  await loader.reload({ resolveProjectTrust: async () => false });
  const { errors, extensions, runtime } = loader.getExtensions();
  expect(errors).toEqual([]);
  runtime.getSettings = () => ({});
  for (const [name, value] of Object.entries(flags)) {
    runtime.flagValues.set(name, value);
  }
  runtime.getAllTools = () => [];
  runtime.getActiveTools = () => [];
  const ctx = {
    cwd,
    hasUI: false,
    mode: 'print',
    isIdle: () => true,
    isProjectTrusted: () => true,
    sessionManager: { getBranch: () => [] },
    ui: { setStatus() {} },
  };
  const own = extensions.filter((item) => item.path.startsWith('<inline:'));
  async function emit(name: string, ...args: Array<unknown>) {
    for (const extension of own) {
      for (const handler of extension.handlers.get(name) ?? []) {
        await handler(...args);
      }
    }
  }
  async function command(name: string, args: string) {
    for (const extension of own) {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      await extension.commands.get(name)?.handler(args, ctx as never);
    }
  }
  await emit('session_start', { reason: 'startup' }, ctx);
  const read = <T>(channel: string) => {
    let value: T | undefined;
    events.emit(channel, (next: T) => {
      value = next;
    });
    return value;
  };
  return { events, command, emit, ctx, read };
}

test('a timed grant keeps its deadline across pause and resume, and restores the sandbox', async ({
  onTestFinished,
}) => {
  const { command, read } = await load(onTestFinished);
  expect(read(sandboxQuery)).toBe('workspace');
  await command('yolo', 'sandbox 15m');
  expect(read(yoloQuery)).toBe('sandbox');
  expect(read(sandboxQuery)).toBe('workspace');

  await command('yolo', 'pause 1m');
  expect(read(yoloQuery)).toBe('off');
  await command('yolo', 'resume');
  expect(read(yoloQuery)).toBe('sandbox');

  vi.advanceTimersByTime(14 * 60_000);
  expect(read(yoloQuery)).toBe('sandbox');
  vi.advanceTimersByTime(2 * 60_000);
  expect(read(yoloQuery)).toBe('off');
  expect(read(sandboxQuery)).toBe('workspace');
});

test('the deadline holds even when its timer never fires', async ({
  onTestFinished,
}) => {
  const { command, read } = await load(onTestFinished);
  await command('yolo', 'all 1m');
  expect(read(yoloQuery)).toBe('all');
  vi.setSystemTime(Date.now() + 2 * 60_000);
  expect(read(yoloQuery)).toBe('off');
});

test('a sandbox grant ends when the sandbox is turned off by hand', async ({
  onTestFinished,
}) => {
  const { command, events, ctx, read } = await load(onTestFinished);
  await command('yolo', 'sandbox');
  expect(read(yoloQuery)).toBe('sandbox');
  events.emit(sandboxSetMode, { mode: 'off', ctx, reply: () => {} });
  expect(read(yoloQuery)).toBe('off');
  expect(read(sandboxQuery)).toBe('off');
});

test('approve all keeps the current sandbox and ask restores prompting', async ({
  onTestFinished,
}) => {
  const { command, read } = await load(onTestFinished);
  await command('safety', 'all 1h');
  expect(read(yoloQuery)).toBe('all');
  expect(read(sandboxQuery)).toBe('workspace');
  await command('safety', 'ask');
  expect(read(yoloQuery)).toBe('off');
  expect(read(sandboxQuery)).toBe('workspace');
});

test('full approval disables the sandbox and leaving it restores the previous mode', async ({
  onTestFinished,
}) => {
  const { command, events, ctx, read } = await load(onTestFinished);
  events.emit(sandboxSetMode, { mode: 'strict', ctx, reply: () => {} });
  await command('yolo', 'full turn');
  expect(read(sandboxQuery)).toBe('off');
  await command('yolo', 'off');
  expect(read(sandboxQuery)).toBe('strict');
});

test('a subagent grant applies until its deadline and rejects bad values', async ({
  onTestFinished,
}) => {
  const live = await load(onTestFinished, {
    approvals: `all@${Date.now() + 60_000}`,
  });
  expect(live.read(yoloQuery)).toBe('all');
  vi.advanceTimersByTime(61_000);
  expect(live.read(yoloQuery)).toBe('off');

  const stale = await load(onTestFinished, {
    approvals: `all@${Date.now() - 1}`,
  });
  expect(stale.read(yoloQuery)).toBe('off');
  // `full` is never accepted from outside; the parent maps it to `all`.
  const full = await load(onTestFinished, {
    approvals: `full@${Date.now() + 60_000}`,
  });
  expect(full.read(yoloQuery)).toBe('off');
});

test('invalid durations change nothing', async ({ onTestFinished }) => {
  const { command, read } = await load(onTestFinished);
  await command('yolo', 'all 25h');
  await command('yolo', 'all soon');
  expect(read(yoloQuery)).toBe('off');
});
