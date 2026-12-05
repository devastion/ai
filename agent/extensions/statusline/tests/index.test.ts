import { deferred } from '@devastion/pi-lib/testing';
/* oxlint-disable eslint/max-lines -- wiring tests script a whole session per case and assert on several outputs; the fake exec script branches on the git sub-command */
import type { ExtensionContext } from '@earendil-works/pi-coding-agent';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { defaultConfig } from '../src/config.ts';
import type { Controller, Deps } from '../src/controller.ts';
import { createStatusline } from '../src/index.ts';
import { createFakePi } from './fake-pi.ts';
import type { ExecScript, FakePi } from './fake-pi.ts';

type Setup = {
  fake: FakePi;
  controller: Controller;
  watchers: Array<{ dir: string; onChange: () => void; closed: boolean }>;
  warnings: string[];
};

function setup(script?: ExecScript, config = defaultConfig(), loadConfig?: Deps['loadConfig']): Setup {
  const fake = createFakePi(script);
  const watchers: Setup['watchers'] = [];
  const warnings: string[] = [];
  const deps: Deps = {
    loadConfig: loadConfig ?? (() => Promise.resolve({ config, warnings })),
    watchHead: (dir, onChange) => {
      const watcher = { dir, onChange, closed: false };
      watchers.push(watcher);
      return {
        close: () => {
          watcher.closed = true;
        },
      };
    },
    home: () => '/home/u',
  };
  const controller = createStatusline(fake.api, deps);
  return { fake, controller, watchers, warnings };
}

function statusCalls(fake: FakePi): number {
  return fake.exec.mock.calls.filter(([, args]) => (args as string[]).includes('status')).length;
}

/** Starts the session and lets the first git refresh finish. */
async function start(fake: FakePi, ctx: ExtensionContext = fake.context()): Promise<void> {
  await fake.emit('session_start', { reason: 'startup' }, ctx);
  await vi.advanceTimersByTimeAsync(0);
}

const NOW_SECONDS = 1_000_000_000;

const CODEX_HEADERS = {
  'x-codex-primary-used-percent': '82',
  'x-codex-primary-window-minutes': '300',
  'x-codex-primary-reset-at': String(NOW_SECONDS + 3600),
  'x-codex-secondary-used-percent': '40',
  'x-codex-secondary-window-minutes': '10080',
  'x-codex-secondary-reset-at': String(NOW_SECONDS + 72 * 3600),
};

describe('statusline wiring', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 1_000_000_000_000 });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('sets the footer, shows git state and never runs git from render', async () => {
    const { fake } = setup();
    await start(fake);
    const footer = fake.mountFooter();
    const callsBefore = fake.exec.mock.calls.length;
    const [line1 = '', line2 = ''] = footer.render(120);
    footer.render(80);

    expect(fake.exec).toHaveBeenCalledTimes(callsBefore);
    expect(line1).toContain('/repo');
    expect(line1).toContain('on ⎇ main');
    expect(line1).toContain('✎ auth-refactor');
    expect(line1).toContain('◈ claude-opus-5-5 ✦ high');
    expect(line2).toContain('42k/200k');
  });

  it('runs the three git commands in parallel with the cwd and a 2 s timeout', async () => {
    const { fake } = setup();
    await start(fake);
    const calls = fake.exec.mock.calls.filter(([, args]) => !(args as string[]).includes('rev-parse'));

    expect(calls).toHaveLength(3);

    for (const [command, , options] of calls) {
      expect(command).toBe('git');
      expect(options).toStrictEqual({ cwd: '/repo', timeout: 2000 });
    }
  });

  it('refreshes git at most twice for ten tool results within 5 s', async () => {
    const { fake } = setup();
    const ctx = fake.context();
    await start(fake, ctx);
    const before = statusCalls(fake);
    for (let i = 0; i < 10; i += 1) {
      await fake.emit('tool_result', { toolName: 'bash', isError: false, input: {} }, ctx);
      await vi.advanceTimersByTimeAsync(400);
    }
    await vi.advanceTimersByTimeAsync(5000);

    expect(statusCalls(fake) - before).toBeLessThanOrEqual(2);
    expect(statusCalls(fake) - before).toBeGreaterThanOrEqual(1);
  });

  it('ignores tool results of read-only tools for git, and refreshes on agent_settled', async () => {
    const { fake } = setup();
    const ctx = fake.context();
    await start(fake, ctx);
    const before = statusCalls(fake);
    await fake.emit('tool_result', { toolName: 'grep', isError: false, input: {} }, ctx);
    await vi.advanceTimersByTimeAsync(6000);

    expect(statusCalls(fake)).toBe(before);

    await fake.emit('agent_settled', { aborted: false }, ctx);

    expect(statusCalls(fake)).toBe(before + 1);
  });

  it('refreshes when .git/HEAD changes and watches the git dir from rev-parse', async () => {
    const { fake, watchers } = setup();
    await start(fake);

    expect(watchers.map((w) => w.dir)).toStrictEqual(['/repo/.git']);

    const before = statusCalls(fake);
    watchers[0]?.onChange();
    await vi.advanceTimersByTimeAsync(0);

    expect(statusCalls(fake)).toBe(before + 1);
  });

  it('clears the stopwatch interval and closes the watcher on session_shutdown', async () => {
    const { fake, watchers } = setup();
    const ctx = fake.context();
    await start(fake, ctx);
    await fake.emit('agent_start', {}, ctx);

    expect(vi.getTimerCount()).toBeGreaterThan(0);

    await fake.emit('session_shutdown', { reason: 'quit' }, ctx);

    expect(vi.getTimerCount()).toBe(0);
    expect(watchers.map((w) => w.closed)).toStrictEqual(watchers.map(() => true));
  });

  it('ticks the stopwatch once per second and stops it when the agent settles', async () => {
    const { fake } = setup();
    const ctx = fake.context();
    await start(fake, ctx);
    const footer = fake.mountFooter();
    await fake.emit('agent_start', {}, ctx);
    await vi.advanceTimersByTimeAsync(65_000);

    expect(footer.render(200)[1]).toContain('⏱ 1m 05s');

    await fake.emit('agent_settled', { aborted: false }, ctx);
    const [, settled] = footer.render(200);
    await vi.advanceTimersByTimeAsync(10_000);

    expect(footer.render(200)[1]).toBe(settled);
  });

  it('does nothing visual in non-TUI modes: no footer, no timer, no git', async () => {
    const { fake } = setup();
    const ctx = fake.context({ mode: 'print' });
    await start(fake, ctx);
    await fake.emit('agent_start', {}, ctx);
    await fake.emit('tool_result', { toolName: 'bash', isError: false, input: {} }, ctx);
    await fake.emit('agent_settled', { aborted: false }, ctx);
    await fake.emit('mcp_servers_change', { servers: [{ name: 'a', config: {} }] }, ctx);

    expect(fake.ui.footerSets).toBe(0);
    expect(fake.exec).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    expect(fake.ui.statuses.size).toBe(0);
  });

  it('shows no git item and no error outside a repository', async () => {
    const { fake } = setup(() => ({ stdout: '', stderr: 'fatal: not a git repository', code: 128 }));
    await start(fake);

    expect(fake.mountFooter().render(120)[0]).not.toContain('⎇');
    expect(fake.ui.notifications).toStrictEqual([]);

    const before = statusCalls(fake);
    await fake.emit('agent_settled', { aborted: false }, fake.context());

    expect(statusCalls(fake)).toBe(before);
  });

  it('keeps the previous git values when a refresh fails', async () => {
    let failing = false;
    const { fake } = setup((args) => {
      if (failing && args.includes('status')) {
        return { stdout: '', stderr: 'timeout', code: 143 };
      }
      return args.includes('rev-parse')
        ? { stdout: '.git\n/repo\n', stderr: '', code: 0 }
        : { stdout: args.includes('status') ? '# branch.head main\n' : '', stderr: '', code: 0 };
    });
    const ctx = fake.context();
    await start(fake, ctx);
    failing = true;
    await fake.emit('agent_settled', { aborted: false }, ctx);

    expect(fake.mountFooter().render(120)[0]).toContain('on ⎇ main');
    expect(fake.ui.notifications).toStrictEqual([]);
  });

  it('shows the statuses that pi gives the footer, in the specified order', async () => {
    const { fake } = setup();
    await start(fake);
    const statuses = new Map([
      ['subagents', 'hidden'],
      ['zeta', 'Z'],
      ['mcp', '⬡ 2'],
      ['checkpoint', '⎌ 3'],
    ]);

    expect(fake.mountFooter(statuses).render(200)[1]).toContain('⎌ 3 ⬡ 2 Z');
  });

  it('publishes the MCP count on session_start and mcp_servers_change', async () => {
    const { fake } = setup();
    fake.mcpServers.push({ name: 'a', config: {} }, { name: 'b', config: { enabled: false } });
    const ctx = fake.context();
    await start(fake, ctx);

    expect(fake.ui.statuses.get('mcp')).toBe('⬡ 1');

    await fake.emit('mcp_servers_change', { servers: [] }, ctx);

    expect(fake.ui.statuses.get('mcp')).toBeUndefined();
  });

  it('reads the rate limit of the current provider from response headers', async () => {
    const { fake } = setup();
    const ctx = fake.context();
    await start(fake, ctx);
    const footer = fake.mountFooter();

    expect(footer.render(200)[1]).not.toContain('◔');

    await fake.emit(
      'after_provider_response',
      {
        status: 200,
        headers: {
          'anthropic-ratelimit-unified-5h-utilization': '0.5',
          'anthropic-ratelimit-unified-5h-reset': String(1_000_000_000 + 3600),
        },
      },
      ctx,
    );

    expect(footer.render(200)[1]).toContain('◔ 5h 50% 1h 0m');
  });

  it('shows both Codex windows with their own countdowns from reset-at headers', async () => {
    const { fake } = setup();
    const ctx = fake.context({ model: { name: 'gpt-5.5', id: 'gpt-5.5', provider: 'openai-codex' } });
    await start(fake, ctx);
    const footer = fake.mountFooter();
    await fake.emit('after_provider_response', { status: 200, headers: CODEX_HEADERS }, ctx);

    expect(footer.render(200)[1]).toContain('◔ 5h 82% 1h 0m · 7d 40% 3d 0h');
  });

  it('re-renders countdowns while idle and hides a Codex window once it resets', async () => {
    const { fake, controller } = setup();
    const ctx = fake.context({ model: { name: 'gpt-5.5', id: 'gpt-5.5', provider: 'openai-codex' } });
    await start(fake, ctx);
    const footer = fake.mountFooter();
    const renders = vi.fn<() => void>();
    controller.store.subscribe(renders);
    await vi.advanceTimersByTimeAsync(60_000);

    expect(renders).not.toHaveBeenCalled();

    await fake.emit('after_provider_response', { status: 200, headers: CODEX_HEADERS }, ctx);
    renders.mockClear();
    await vi.advanceTimersByTimeAsync(15_000);

    // oxlint-disable-next-line vitest/prefer-called-times -- the two rules contradict each other
    expect(renders).toHaveBeenCalledOnce();

    await vi.advanceTimersByTimeAsync(3_600_000);
    const [, line2 = ''] = footer.render(200);

    expect([line2.includes('5h'), line2.includes('◔ 7d 40% 2d 22h')]).toStrictEqual([false, true]);
  });

  it('renders once after a reset that a stalled idle check passed by hours', async () => {
    const { fake, controller } = setup();
    const ctx = fake.context({ model: { name: 'gpt-5.5', id: 'gpt-5.5', provider: 'openai-codex' } });
    await start(fake, ctx);
    const footer = fake.mountFooter();
    const headers = Object.fromEntries(Object.entries(CODEX_HEADERS).filter(([key]) => key.includes('primary')));
    await fake.emit('after_provider_response', { status: 200, headers }, ctx);
    const renders = vi.fn<() => void>();
    controller.store.subscribe(renders);
    // The machine sleeps for two hours: the clock jumps, no timer fires in between.
    vi.setSystemTime(Date.now() + 2 * 3_600_000);
    await vi.advanceTimersByTimeAsync(15_000);

    // oxlint-disable-next-line vitest/prefer-called-times -- the two rules contradict each other
    expect(renders).toHaveBeenCalledOnce();
    expect(footer.render(200)[1]).not.toContain('◔');

    await vi.advanceTimersByTimeAsync(60_000);

    // oxlint-disable-next-line vitest/prefer-called-times -- the two rules contradict each other
    expect(renders).toHaveBeenCalledOnce();
  });

  it('leaves no timer when the session shuts down while start awaits the config', async () => {
    const gate = deferred<boolean>();
    const { fake } = setup(undefined, defaultConfig(), async () => {
      await gate.promise;
      return { config: defaultConfig(), warnings: [] };
    });
    const ctx = fake.context();
    const starting = fake.emit('session_start', { reason: 'startup' }, ctx);
    await fake.emit('session_shutdown', { reason: 'quit' }, ctx);
    gate.resolve(true);
    await starting;
    await vi.advanceTimersByTimeAsync(0);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('leaves no timer behind when a second session_start overtakes the first', async () => {
    const gate = deferred<boolean>();
    let calls = 0;
    const { fake } = setup(undefined, defaultConfig(), async () => {
      calls += 1;
      if (calls === 1) {
        await gate.promise;
      }
      return { config: defaultConfig(), warnings: [] };
    });
    const ctx = fake.context();
    const first = fake.emit('session_start', { reason: 'startup' }, ctx);
    await fake.emit('session_start', { reason: 'reload' }, ctx);
    gate.resolve(true);
    await first;
    await vi.advanceTimersByTimeAsync(0);
    await fake.emit('session_shutdown', { reason: 'quit' }, ctx);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('updates the model, thinking level and session name from events', async () => {
    const { fake } = setup();
    const ctx = fake.context();
    await start(fake, ctx);
    const footer = fake.mountFooter();
    await fake.emit('model_select', { model: { name: '', id: 'gpt-x', provider: 'openai' } }, ctx);
    await fake.emit('thinking_level_select', { level: 'off' }, ctx);
    await fake.emit('session_info_changed', { name: undefined }, ctx);
    const [line1 = ''] = footer.render(200);

    expect(line1).toContain('◈ gpt-x');
    expect(line1).not.toContain('✦');
    expect(line1).not.toContain('✎');
  });

  it('reads cost and cache from the branch one tick after message_end', async () => {
    const { fake } = setup();
    const branch: unknown[] = [];
    const ctx = fake.context({ branch });
    await start(fake, ctx);
    const footer = fake.mountFooter();
    branch.push({
      type: 'message',
      message: { role: 'assistant', usage: { input: 0, cacheRead: 9, cacheWrite: 1, cost: { total: 0.5 } } },
    });
    await fake.emit('message_end', {}, ctx);
    await vi.advanceTimersByTimeAsync(0);

    expect(footer.render(200)[1]).toContain('cache 90%');
    expect(footer.render(200)[1]).toContain('◎ $0.50');
  });

  it('adds project skills from read results and rebuilds them from the branch on session_tree', async () => {
    const { fake } = setup();
    const branch: unknown[] = [];
    const ctx = fake.context({ branch });
    await start(fake, ctx);
    const footer = fake.mountFooter();
    await fake.emit(
      'tool_result',
      { toolName: 'read', isError: false, input: { path: '/repo/.agents/skills/tdd/SKILL.md' } },
      ctx,
    );
    await fake.emit(
      'tool_result',
      { toolName: 'read', isError: true, input: { path: '/repo/.agents/skills/bad/SKILL.md' } },
      ctx,
    );

    expect(footer.render(200)[0]).toContain('◆ tdd');
    expect(footer.render(200)[0]).not.toContain('bad');

    await fake.emit('session_tree', {}, ctx);

    expect(footer.render(200)[0]).not.toContain('◆');
  });

  it('warns about config problems, and /statusline reload reloads and refreshes git', async () => {
    const { fake, warnings } = setup();
    warnings.push('statusline: bad key');
    const ctx = fake.context();
    await start(fake, ctx);

    expect(fake.ui.notifications).toStrictEqual([{ message: 'statusline: bad key', type: 'warning' }]);

    const before = statusCalls(fake);
    await fake.command('statusline', 'reload', ctx);

    expect(statusCalls(fake)).toBe(before + 1);
    expect(fake.ui.notifications.at(-1)?.message).toContain('reloaded with 1 warning');
  });

  it('reports non-TUI reload without side effects', async () => {
    const { fake } = setup();
    const ctx = fake.context({ mode: 'rpc' });
    await fake.command('statusline', 'reload', ctx);

    expect(fake.ui.notifications.at(-1)?.message).toContain('TUI only');
    expect(fake.exec).not.toHaveBeenCalled();
  });

  it('replaces the previous session cleanly when session_start fires again', async () => {
    const { fake, watchers } = setup();
    const ctx = fake.context();
    await start(fake, ctx);
    await fake.emit('session_start', { reason: 'reload' }, ctx);

    expect(watchers.map((w) => w.closed)).toStrictEqual([true, false]);
  });
});
