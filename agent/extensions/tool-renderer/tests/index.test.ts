/* oxlint-disable typescript/require-await, require-await -- fake loaders are async by contract */
import { createFakePiCore, createUiRecord, recordingUi } from '@devastion/pi-lib/testing';
import type { ToolRenderers } from '@earendil-works/pi-coding-agent';
import { Text } from '@earendil-works/pi-tui';
import { describe, expect, it, vi } from 'vitest';

import { parseConfig } from '../src/config.ts';
import { createToolRendererExtension, importBuiltInRenderers, savedMode } from '../src/index.ts';
import type { ToolRendererDeps } from '../src/index.ts';

type Resolver = (name: string, next: () => ToolRenderers | undefined) => ToolRenderers | undefined;

function noBuiltIns(): Record<string, ToolRenderers> | undefined {
  const none: Array<Record<string, ToolRenderers>> = [];
  return none.at(0);
}

/** `next()` of a tool nothing registered. */
function noRenderers(): ToolRenderers | undefined {
  const none: ToolRenderers[] = [];
  return none.at(0);
}

const theme = {
  fg: (color: string, value: string) => `[${color}]${value}[/${color}]`,
  bold: (value: string) => value,
} as never;

function context(extra: Record<string, unknown> = {}): never {
  return {
    args: { path: 'a.ts' },
    cwd: '/proj',
    isError: false,
    isPartial: false,
    expanded: false,
    durationMs: undefined,
    outputPad: 0,
    lastComponent: undefined,
    state: {},
    ...extra,
  } as never;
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
    loadConfig: async () => parseConfig(options.config ?? {}, 'tool-renderer.json'),
    loadBuiltIns: options.builtIns ?? (async () => ({ read: builtIn.renderers, bash: builtIn.renderers })),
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

function text(component: { render: (width: number) => string[] }): string {
  return component.render(200).join('\n').trim();
}

describe('tool-renderer extension', () => {
  it('registers a resolver and no tool', () => {
    const s = setup();
    expect(s.core.toolRenderers).toHaveLength(1);
    expect(s.core.tools.size).toBe(0);
  });

  it('draws compact rows for a built-in renderer', async () => {
    const s = setup();
    await s.start();
    const renderers = s.resolver('read', () => s.builtIn.renderers);
    expect(renderers).not.toBe(s.builtIn.renderers);
    const callRow = renderers?.renderCall?.({ path: 'a.ts' }, theme, context());
    expect(text(callRow as never)).toContain('read');
    const rendered = renderers?.renderResult?.(
      { content: [{ type: 'text', text: 'a\nb' }], details: undefined },
      { expanded: false, isPartial: false },
      theme,
      context(),
    );
    expect(text(rendered as never)).toContain('2 lines');
    expect(s.builtIn.call).not.toHaveBeenCalled();
  });

  it('shows running… while partial', async () => {
    const s = setup();
    await s.start();
    const renderers = s.resolver('bash', () => s.builtIn.renderers);
    const rendered = renderers?.renderResult?.(
      { content: [], details: undefined },
      { expanded: false, isPartial: true },
      theme,
      context(),
    );
    expect(text(rendered as never)).toContain('running…');
  });

  it('passes another extension’s override through unchanged', async () => {
    const s = setup();
    await s.start();
    const override: ToolRenderers = {
      renderCall: () => new Text('custom', 0, 0),
      renderResult: () => new Text('custom result', 0, 0),
    };
    expect(s.resolver('bash', () => override)).toBe(override);
  });

  it('passes unknown tools and missing renderers through', async () => {
    const s = setup();
    await s.start();
    const other: ToolRenderers = {};
    expect(s.resolver('web_fetch', () => other)).toBe(other);
    expect(s.resolver('web_fetch', noRenderers)).toBeUndefined();
    expect(s.resolver('bash', () => other)).toBe(other);
  });

  it('recognises renderers built by a second call of the same factory', async () => {
    const real = await importBuiltInRenderers();
    expect(real).toBeDefined();
    const s = setup({ builtIns: async () => real });
    await s.start();
    const fresh = await importBuiltInRenderers();
    for (const tool of ['read', 'bash', 'edit', 'write', 'grep', 'find', 'ls']) {
      const orig = fresh?.[tool];
      expect(s.resolver(tool, () => orig)).not.toBe(orig);
    }
  });

  it('does nothing when pi’s built-in renderers cannot be reached', async () => {
    const s = setup({ builtIns: async () => noBuiltIns() });
    await s.start();
    expect(s.ui.notifications.map((n) => n.type)).toStrictEqual(['warning']);
    expect(s.resolver('read', () => s.builtIn.renderers)).toBe(s.builtIn.renderers);
  });

  it('draws unregistered tools only in compact mode', async () => {
    const s = setup();
    await s.start();
    expect(s.resolver('ls', noRenderers)?.renderResult).toBeDefined();
    await s.core.command('tool-render', 'full', s.ctx);
    expect(s.resolver('ls', noRenderers)).toBeUndefined();
  });

  it('delegates to the original in full mode and drops its own last component', async () => {
    const s = setup();
    await s.start();
    const renderers = s.resolver('read', () => s.builtIn.renderers);
    const ours = renderers?.renderCall?.({ path: 'a.ts' }, theme, context()) as never;
    await s.core.command('tool-render', 'full', s.ctx);
    const returned = renderers?.renderCall?.({ path: 'a.ts' }, theme, context({ lastComponent: ours }));
    expect(text(returned as never)).toBe('orig call read');
    const builtInCalls = s.builtIn.call.mock.calls;
    expect(builtInCalls).toHaveLength(1);
    expect((s.builtIn.call.mock.calls[0] as unknown[])[2]).toMatchObject({ lastComponent: undefined });
    const origResult = renderers?.renderResult?.(
      { content: [], details: undefined },
      { expanded: false, isPartial: false },
      theme,
      context(),
    );
    expect(text(origResult as never)).toBe('orig result read');
  });

  it('falls back to the original and warns once over two failures', async () => {
    const s = setup();
    await s.start();
    const renderers = s.resolver('read', () => s.builtIn.renderers);
    const broken = {
      content: undefined,
      get details(): never {
        throw new Error('bad details');
      },
    } as never;
    for (let i = 0; i < 2; i += 1) {
      const rendered = renderers?.renderResult?.(broken, { expanded: false, isPartial: false }, theme, context());
      expect(text(rendered as never)).toBe('orig result read');
    }
    expect(s.ui.notifications.filter((n) => n.type === 'warning')).toHaveLength(1);
    await s.start();
    renderers?.renderResult?.(broken, { expanded: false, isPartial: false }, theme, context());
    expect(s.ui.notifications.filter((n) => n.type === 'warning')).toHaveLength(2);
  });

  it('lets an error of the original propagate', async () => {
    const s = setup();
    await s.start();
    s.builtIn.result.mockImplementation(() => {
      throw new Error('original failed');
    });
    const renderers = s.resolver('read', () => s.builtIn.renderers);
    await s.core.command('tool-render', 'full', s.ctx);
    expect(() =>
      renderers?.renderResult?.(
        { content: [], details: undefined },
        { expanded: false, isPartial: false },
        theme,
        context(),
      ),
    ).toThrow('original failed');
  });
});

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

function entry(mode: unknown): unknown {
  return { type: 'custom', customType: 'tool-render:mode', data: { mode } };
}

describe('savedMode', () => {
  it('reads the newest valid entry', () => {
    expect(savedMode([entry('full'), entry('compact')])).toBe('compact');
    expect(savedMode([entry('full'), entry('bogus')])).toBe('full');
    expect(savedMode([{ type: 'message' }])).toBeUndefined();
  });
});
