import { createFakePiCore, createUiRecord, recordingUi } from '@devastion/pi-lib/testing';
import type { ToolRenderers } from '@earendil-works/pi-coding-agent';
import { Text } from '@earendil-works/pi-tui';
import { describe, expect, it, vi } from 'vitest';

import { parseConfig } from '../src/config.ts';
import { createToolRendererExtension } from '../src/index.ts';
import type { ToolRendererDeps } from '../src/index.ts';

type Resolver = (name: string, next: () => ToolRenderers | undefined) => ToolRenderers | undefined;

/** `next()` of a tool nothing registered. */
function noRenderers(): ToolRenderers | undefined {
  const none: ToolRenderers[] = [];
  return none.at(0);
}

/** Built-in stand-ins: spies with distinct source text, so a foreign override can differ. */
function createBuiltIn(label: string): {
  renderers: ToolRenderers;
  call: ReturnType<typeof vi.fn>;
  result: ReturnType<typeof vi.fn>;
} {
  const call = vi.fn<(...args: unknown[]) => Text>(() => new Text(`orig call ${label}`, 0, 0));
  const result = vi.fn<(...args: unknown[]) => Text>(() => new Text(`orig result ${label}`, 0, 0));
  return {
    renderers: {
      renderCall: (a, t, c) => call(a, t, c),
      renderResult: (r, o, t, c) => result(r, o, t, c),
    },
    call,
    result,
  };
}

function setup(options: { config?: unknown; builtIns?: ToolRendererDeps['loadBuiltIns'] } = {}): {
  core: ReturnType<typeof createFakePiCore>;
  ui: ReturnType<typeof createUiRecord>;
  ctx: never;
  resolver: Resolver;
  expandedCalls: boolean[];
  builtIn: ReturnType<typeof createBuiltIn>;
  start: () => Promise<void>;
} {
  const core = createFakePiCore();
  const builtIn = createBuiltIn('read');
  createToolRendererExtension({
    loadConfig: () => Promise.resolve(parseConfig(options.config ?? {}, 'tool-renderer.json')),
    loadBuiltIns: options.builtIns ?? (() => Promise.resolve({ read: builtIn.renderers, bash: builtIn.renderers })),
  })(core.api);
  const ui = createUiRecord();
  const expandedCalls: boolean[] = [];
  const ctx = {
    ui: {
      ...recordingUi(ui),
      getToolsExpanded: () => false,
      setToolsExpanded: (value: boolean) => expandedCalls.push(value),
    },
    sessionManager: {
      getBranch: () => core.entries.map((item) => ({ type: 'custom', customType: item.type, data: item.data })),
    },
  } as never;
  return {
    core,
    ui,
    ctx,
    resolver: core.toolRenderers[0] as Resolver,
    expandedCalls,
    builtIn,
    start: async () => {
      await core.emit('session_start', { type: 'session_start', reason: 'startup' }, ctx);
    },
  };
}

describe('/tool-render', () => {
  it('shows, sets and persists the mode and redraws', async () => {
    const s = setup();
    await s.start();
    await s.core.command('tool-render', '', s.ctx);

    expect(s.ui.notifications.at(-1)?.message).toBe('tool-render: compact');

    await s.core.command('tool-render', 'full', s.ctx);

    expect(s.core.entries).toStrictEqual([{ type: 'tool-render:mode', data: { mode: 'full' } }]);
    expect(s.expandedCalls).toStrictEqual([true, false]);

    await s.core.command('tool-render', 'huge', s.ctx);

    expect(s.ui.notifications.at(-1)?.type).toBe('warning');
    expect(s.core.entries).toHaveLength(1);
  });

  it('restores the saved mode on start and on tree navigation, else the configured default', async () => {
    const s = setup({ config: { defaultMode: 'full' } });
    await s.start();

    expect(s.resolver('ls', noRenderers)).toBeUndefined();

    s.core.entries.push({ type: 'tool-render:mode', data: { mode: 'compact' } });
    await s.core.emit('session_tree', { type: 'session_tree' }, s.ctx);

    expect(s.resolver('ls', noRenderers)).toBeDefined();
  });

  it('warns about config problems at session start', async () => {
    const s = setup({ config: { defaultMode: 'tiny' } });
    await s.start();

    expect(s.ui.notifications).toHaveLength(1);
  });
});
