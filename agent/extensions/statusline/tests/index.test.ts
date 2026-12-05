import { deferred } from '@devastion/pi-lib/testing';
/* oxlint-disable eslint/max-lines -- wiring tests script a whole session per case and assert on several outputs; the fake exec script branches on the git sub-command */
import type { ExtensionContext } from '@earendil-works/pi-coding-agent';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { defaultConfig } from '../src/config.ts';
import type { Controller, Deps } from '../src/controller.ts';
import { createStatusline } from '../src/index.ts';
import { RATE_MAX_AGE_MS } from '../src/ratelimit.ts';
import { RATE_TICK_MS } from '../src/ratetick.ts';
import { createFakePi, repoReply } from './fake-pi.ts';
import type { ExecScript, FakePi } from './fake-pi.ts';

type Setup = {
  fake: FakePi;
  controller: Controller;
  watchers: Array<{ dir: string; onChange: () => void; closed: boolean }>;
  warnings: string[];
};

function setup(
  script?: ExecScript,
  config = defaultConfig(),
  loadConfig?: Deps['loadConfig'],
  gitDirIdentity: Deps['gitDirIdentity'] = (dir) => Promise.resolve(dir),
): Setup {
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
    gitDirIdentity,
    home: () => '/home/u',
  };
  const controller = createStatusline(fake.api, deps);
  return { fake, controller, watchers, warnings };
}

function statusCalls(fake: FakePi): number {
  return fake.exec.mock.calls.filter(([, args]) => args.includes('status')).length;
}

/** Starts the session and lets the first git refresh finish. */
async function start(fake: FakePi, ctx: ExtensionContext = fake.context()): Promise<void> {
  await fake.emit('session_start', { reason: 'startup' }, ctx);
  await vi.advanceTimersByTimeAsync(0);
}

const NOW_SECONDS = 1_000_000_000;
const TIMEOUT_REPLY = { stdout: '', stderr: 'timeout', code: 143 };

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

  it('runs the three git commands with the cwd and a 2 s timeout', async () => {
    const { fake } = setup();
    await start(fake);
    const calls = fake.exec.mock.calls.filter(([, args]) => !args.includes('rev-parse'));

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
    await vi.advanceTimersByTimeAsync(0);

    expect(fake.mountFooter().render(120)[0]).toContain('on ⎇ main');
    expect(fake.ui.notifications).toStrictEqual([]);
  });

  it('shows fresh status with compatible stale components, but clears them on repo replacement', async () => {
    let changed = false;
    let replaced = false;
    const { fake, controller } = setup((args) => {
      if (replaced && args.includes('rev-parse')) {
        return { stdout: '/other-git-dir\n/repo\n', stderr: '', code: 0 };
      }
      if (args.includes('stash') || args.includes('diff')) {
        if (changed) {
          return { stdout: '', stderr: 'timeout', code: 143 };
        }
        if (args.includes('stash')) {
          return { stdout: 'stash@{0}: old\n', stderr: '', code: 0 };
        }
      }
      if (changed && args.includes('status')) {
        return { stdout: '# branch.oid abc\n# branch.head main\n? new.txt\n', stderr: '', code: 0 };
      }
      return repoReply(args);
    });
    const ctx = fake.context();
    await start(fake, ctx);
    changed = true;
    await fake.emit('agent_settled', {}, ctx);
    await vi.advanceTimersByTimeAsync(0);

    expect(controller.store.state.git).toMatchObject({ staged: 0, untracked: 1, stashes: 1, added: 10, removed: 2 });

    replaced = true;
    await fake.command('statusline', 'reload', ctx);
    await vi.advanceTimersByTimeAsync(0);

    expect(controller.store.state.git).toMatchObject({ staged: 0, untracked: 1, stashes: 0, added: 0, removed: 0 });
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

  it('retains usage through headerless responses without extending the no-reset freshness deadline', async () => {
    const { fake, controller } = setup();
    const ctx = fake.context();
    await start(fake, ctx);
    const footer = fake.mountFooter();
    await fake.emit(
      'after_provider_response',
      {
        status: 200,
        headers: { 'anthropic-ratelimit-unified-5h-utilization': '0.5' },
      },
      ctx,
    );
    const renders = vi.fn<() => void>();
    controller.store.subscribe(renders);
    await vi.advanceTimersByTimeAsync(RATE_TICK_MS);

    expect(renders).not.toHaveBeenCalled();

    vi.setSystemTime(Date.now() + RATE_MAX_AGE_MS - 2 * RATE_TICK_MS);
    await fake.emit('after_provider_response', { status: 200, headers: {} }, ctx);

    expect(footer.render(200)[1]).toContain('◔ 5h 50%');

    await vi.advanceTimersByTimeAsync(RATE_TICK_MS);

    // oxlint-disable-next-line vitest/prefer-called-times -- the two rules contradict each other
    expect(renders).toHaveBeenCalledOnce();
    expect(footer.render(200)[1]).not.toContain('◔');

    await vi.advanceTimersByTimeAsync(2 * RATE_TICK_MS);

    // oxlint-disable-next-line vitest/prefer-called-times -- the two rules contradict each other
    expect(renders).toHaveBeenCalledOnce();
  });

  it('caps a far-future Codex countdown at the freshness deadline', async () => {
    const { fake } = setup();
    const ctx = fake.context({ model: { name: 'gpt-5.5', id: 'gpt-5.5', provider: 'openai-codex' } });
    await start(fake, ctx);
    const footer = fake.mountFooter();
    await fake.emit('after_provider_response', { status: 200, headers: CODEX_HEADERS }, ctx);
    vi.setSystemTime(Date.now() + RATE_MAX_AGE_MS - 1);

    expect(footer.render(200)[1]).toContain('◔ 7d 40%');

    vi.setSystemTime(Date.now() + 1);

    expect(footer.render(200)[1]).not.toContain('◔');
  });

  it('hides an OpenAI API observation at its reset before the age cap', async () => {
    const { fake } = setup();
    const ctx = fake.context({ model: { name: 'gpt', id: 'gpt', provider: 'openai' } });
    await start(fake, ctx);
    const footer = fake.mountFooter();
    await fake.emit(
      'after_provider_response',
      {
        status: 200,
        headers: {
          'x-ratelimit-limit-requests': '100',
          'x-ratelimit-remaining-requests': '50',
          'x-ratelimit-reset-requests': '15s',
        },
      },
      ctx,
    );

    expect(footer.render(200)[1]).toContain('◔ req 50%');

    await vi.advanceTimersByTimeAsync(RATE_TICK_MS);

    expect(footer.render(200)[1]).not.toContain('◔');
  });

  it.each([
    {
      provider: 'anthropic',
      headers: {
        'anthropic-ratelimit-unified-representative-claim': 'five_hour',
        'anthropic-ratelimit-unified-5h-utilization': '0.2',
        'anthropic-ratelimit-unified-5h-reset': String(NOW_SECONDS + RATE_TICK_MS / 1000),
        'anthropic-ratelimit-unified-7d-utilization': '0.8',
      },
      preferred: '◔ 5h 20%',
      fallback: '◔ 7d 80%',
    },
    {
      provider: 'openai',
      headers: {
        'x-ratelimit-limit-requests': '100',
        'x-ratelimit-remaining-requests': '10',
        'x-ratelimit-reset-requests': '15s',
        'x-ratelimit-limit-tokens': '100',
        'x-ratelimit-remaining-tokens': '75',
      },
      preferred: '◔ req 90%',
      fallback: '◔ tok 25%',
    },
  ])(
    'promotes the other $provider window on an idle reset without showing both',
    async ({ provider, headers, preferred, fallback }) => {
      const { fake, controller } = setup();
      const ctx = fake.context({ model: { name: 'model', id: 'model', provider } });
      await start(fake, ctx);
      const footer = fake.mountFooter();
      await fake.emit('after_provider_response', { status: 200, headers }, ctx);

      expect(footer.render(200)[1]).toContain(preferred);
      expect(footer.render(200)[1]).not.toContain(fallback.slice(2));

      const renders = vi.fn<() => void>();
      controller.store.subscribe(renders);
      await vi.advanceTimersByTimeAsync(RATE_TICK_MS);

      // oxlint-disable-next-line vitest/prefer-called-times -- the two rules contradict each other
      expect(renders).toHaveBeenCalledOnce();
      expect(footer.render(200)[1]).not.toContain(preferred);
      expect(footer.render(200)[1]).toContain(fallback);
    },
  );

  it('merges a partial Codex response by slot, keeping the omitted window until its original reset', async () => {
    const { fake } = setup();
    const ctx = fake.context({ model: { name: 'gpt-5.5', id: 'gpt-5.5', provider: 'openai-codex' } });
    await start(fake, ctx);
    const footer = fake.mountFooter();
    const headers = {
      ...CODEX_HEADERS,
      'x-codex-secondary-window-minutes': '300',
      'x-codex-secondary-reset-after-seconds': '15',
      'x-codex-secondary-reset-at': '',
    };
    await fake.emit('after_provider_response', { status: 200, headers }, ctx);

    expect(footer.render(200)[1]).toMatch(/◔ 5h 82% .*· 5h 40%/u);

    const elapsed = 5000;
    await vi.advanceTimersByTimeAsync(elapsed);
    await fake.emit(
      'after_provider_response',
      {
        status: 200,
        headers: {
          'x-codex-primary-used-percent': '90',
          'x-codex-primary-window-minutes': '10080',
        },
      },
      ctx,
    );

    expect(footer.render(200)[1]).toContain('◔ 7d 90% · 5h 40%');
    expect(footer.render(200)[1]).not.toContain('82%');

    await vi.advanceTimersByTimeAsync(RATE_TICK_MS - elapsed);

    expect(footer.render(200)[1]).toContain('◔ 7d 90%');
    expect(footer.render(200)[1]).not.toContain('40%');
  });

  it('leaves no timer when the session shuts down while start awaits the config', async () => {
    const gate = deferred<boolean>();
    const { fake } = setup(undefined, defaultConfig(), async () => {
      await gate.promise;
      return { config: defaultConfig(), warnings: ['obsolete warning'] };
    });
    const ctx = fake.context();
    const starting = fake.emit('session_start', { reason: 'startup' }, ctx);
    await fake.emit('session_shutdown', { reason: 'quit' }, ctx);
    gate.resolve(true);
    await starting;
    await vi.advanceTimersByTimeAsync(0);

    expect(vi.getTimerCount()).toBe(0);
    expect(fake.ui.notifications).toStrictEqual([]);
    expect(fake.ui.footerSets).toBe(0);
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

  it('does not attach a watcher when obsolete Git discovery finishes after a restart', async () => {
    const { fake, controller, watchers } = setup();
    const gate = deferred<ReturnType<ExecScript>>();
    fake.exec.mockReturnValueOnce(gate.promise);
    const obsolete = fake.context({ cwd: '/old' });
    const starting = fake.emit('session_start', {}, obsolete);
    await vi.advanceTimersByTimeAsync(0);

    expect(fake.exec).toHaveBeenCalledWith('git', ['rev-parse', '--git-dir', '--show-toplevel'], {
      cwd: '/old',
      timeout: 2000,
    });

    await start(fake);
    gate.resolve(repoReply(['rev-parse']));
    await starting;

    expect(watchers.map(({ dir, closed }) => [dir, closed])).toStrictEqual([['/repo/.git', false]]);
    expect(statusCalls(fake)).toBe(1);
    expect(controller.store.state.cwd).toBe('/repo');
  });

  it('serializes reloads and discards a pending one on restart', async () => {
    const gate = deferred<boolean>();
    const loadConfig = vi.fn<Deps['loadConfig']>().mockResolvedValue({ config: defaultConfig(), warnings: [] });
    const { fake, controller } = setup(undefined, defaultConfig(), loadConfig);
    const ctx = fake.context();
    await start(fake, ctx);
    loadConfig.mockImplementationOnce(async () => {
      await gate.promise;
      return { config: { ...defaultConfig(), maxSkills: 0 }, warnings: ['obsolete config'] };
    });
    const first = fake.command('statusline', 'reload', ctx);
    const second = fake.command('statusline', 'reload', ctx);
    await vi.advanceTimersByTimeAsync(0);

    expect(loadConfig).toHaveBeenCalledTimes(2);

    await start(fake, fake.context({ cwd: '/new' }));
    gate.resolve(true);
    await Promise.all([first, second]);

    expect(loadConfig).toHaveBeenCalledTimes(3);
    expect(controller.store.state.config).toStrictEqual(defaultConfig());
    expect(fake.ui.notifications).toStrictEqual([]);
    expect(statusCalls(fake)).toBe(2);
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

  it('rediscovers Git after init and replays previously read repository-root skills', async () => {
    let initialized = false;
    const { fake, controller, watchers } = setup((args) => {
      if (!initialized) {
        return { stdout: '', stderr: 'fatal: not a git repository', code: 128 };
      }
      return args.includes('rev-parse') ? { stdout: '../.git\n/repo\n', stderr: '', code: 0 } : repoReply(args);
    });
    const path = '/repo/.agents/skills/tdd/SKILL.md';
    const ctx = fake.context({
      cwd: '/repo/sub',
      branch: [
        {
          type: 'message',
          message: {
            role: 'assistant',
            content: [{ type: 'toolCall', id: 'read1', name: 'read', arguments: { path } }],
          },
        },
        { type: 'message', message: { role: 'toolResult', toolCallId: 'read1', isError: false } },
      ],
    });
    await start(fake, ctx);

    expect(controller.store.state.skills).toStrictEqual([]);
    expect(controller.store.state.git).toBeUndefined();
    expect(watchers).toHaveLength(0);

    initialized = true;
    await fake.command('statusline', 'reload', ctx);
    await vi.advanceTimersByTimeAsync(0);

    expect(watchers.map(({ dir, closed }) => [dir, closed])).toStrictEqual([['/repo/.git', false]]);
    expect(controller.store.state.skills).toStrictEqual([path]);
    expect(controller.store.state.git?.branch).toBe('main');
  });

  it('preserves successful skill reads received during reload before persistence', async () => {
    const { fake, controller } = setup();
    const ctx = fake.context({ cwd: '/repo/sub' });
    await start(fake, ctx);
    const discovery = deferred<ReturnType<ExecScript>>();
    fake.exec.mockReturnValueOnce(discovery.promise);
    const reloading = fake.command('statusline', 'reload', ctx);
    await vi.advanceTimersByTimeAsync(0);
    const path = '/repo/.agents/skills/tdd/SKILL.md';
    await fake.emit('tool_result', { toolName: 'read', input: { path }, isError: false }, ctx);
    discovery.resolve(repoReply(['rev-parse']));
    await reloading;

    expect(controller.store.state.skills).toStrictEqual([path]);

    await fake.emit('session_tree', {}, ctx);

    expect(controller.store.state.skills).toStrictEqual([]);
  });

  it('rediscovers the roots and installs a watcher when Git appears between discovery and status', async () => {
    const discovery = deferred<ReturnType<ExecScript>>();
    const { fake, controller, watchers } = setup();
    fake.exec.mockResolvedValueOnce({ code: 128, stdout: '', stderr: 'fatal: not a git repository' });
    fake.exec.mockImplementation((_command, args) =>
      args.includes('rev-parse') ? discovery.promise : Promise.resolve(repoReply(args)),
    );
    const ctx = fake.context({ cwd: '/repo/sub' });
    const starting = fake.emit('session_start', {}, ctx);
    const path = '/repo/.agents/skills/tdd/SKILL.md';
    await vi.advanceTimersByTimeAsync(0);
    await starting;
    await fake.emit('tool_result', { toolName: 'read', input: { path }, isError: false }, ctx);

    expect(controller.store.state.skills).toStrictEqual([]);

    discovery.resolve({ code: 0, stdout: '../.git\n/repo\n', stderr: '' });
    await vi.advanceTimersByTimeAsync(0);

    expect(watchers.map(({ dir, closed }) => [dir, closed])).toStrictEqual([['/repo/.git', false]]);
    expect(controller.store.state.skills).toStrictEqual([path]);
    expect(controller.store.state.git?.branch).toBe('main');
  });

  it('retains the in-flight snapshot for the same repo and ignores triggers during discovery', async () => {
    const { fake, controller, watchers } = setup();
    const ctx = fake.context();
    await start(fake, ctx);
    const status = deferred<ReturnType<ExecScript>>();
    fake.exec.mockReturnValueOnce(status.promise);
    await fake.emit('agent_settled', {}, ctx);
    const discovery = deferred<ReturnType<ExecScript>>();
    fake.exec.mockImplementation((_command, args) => {
      if (args.includes('rev-parse')) {
        return discovery.promise;
      }
      return Promise.resolve(args.includes('status') ? TIMEOUT_REPLY : repoReply(args));
    });
    const reloading = fake.command('statusline', 'reload', ctx);
    await vi.advanceTimersByTimeAsync(0);

    expect(fake.exec).toHaveBeenCalledTimes(6);

    status.resolve({ code: 0, stdout: '# branch.oid abc\n# branch.head next\n', stderr: '' });
    await vi.advanceTimersByTimeAsync(0);
    const before = statusCalls(fake);
    watchers[0]?.onChange();
    await fake.emit('agent_settled', {}, ctx);

    expect(fake.exec).toHaveBeenCalledTimes(8);

    discovery.resolve(repoReply(['rev-parse']));
    await reloading;
    watchers[0]?.onChange();
    await vi.advanceTimersByTimeAsync(0);

    expect(statusCalls(fake)).toBe(before + 1);
    expect(watchers.map(({ closed }) => closed)).toStrictEqual([true, false]);
    expect(controller.store.state.git).toMatchObject({ branch: 'next', added: 10, removed: 2 });
  });

  it('keeps the previous watcher, roots and snapshot on transient discovery and status failures', async () => {
    let failing = false;
    const { fake, controller, watchers } = setup((args) => {
      if (failing && (args.includes('rev-parse') || args.includes('status'))) {
        return TIMEOUT_REPLY;
      }
      return repoReply(args);
    });
    const ctx = fake.context({ cwd: '/repo/sub' });
    await start(fake, ctx);
    const snapshot = controller.store.state.git;
    failing = true;
    await fake.command('statusline', 'reload', ctx);
    await vi.advanceTimersByTimeAsync(0);
    const path = '/repo/.agents/skills/tdd/SKILL.md';
    await fake.emit('tool_result', { toolName: 'read', isError: false, input: { path } }, ctx);

    expect(controller.store.state.git).toBe(snapshot);
    expect(controller.store.state.skills).toStrictEqual([path]);
    expect(watchers.map(({ dir, closed }) => [dir, closed])).toStrictEqual([['/repo/sub/.git', false]]);

    const before = statusCalls(fake);
    watchers[0]?.onChange();
    await vi.advanceTimersByTimeAsync(0);

    expect(statusCalls(fake)).toBe(before + 1);
  });

  it.each([
    ['new', 0, 0],
    [undefined, 0, 0],
    ['original', 10, 1],
  ] as const)(
    'reuses components across reload only with a matching git-dir identity (%s)',
    async (nextIdentity, added, stashes) => {
      let secondaryFailure = false;
      let identity: string | undefined = 'original';
      function script(args: Parameters<ExecScript>[0]): ReturnType<ExecScript> {
        if (secondaryFailure && (args.includes('diff') || args.includes('stash'))) {
          return TIMEOUT_REPLY;
        }
        return args.includes('stash') ? { code: 0, stdout: 'stash@{0}: old\n', stderr: '' } : repoReply(args);
      }
      const { fake, controller } = setup(script, defaultConfig(), undefined, () => Promise.resolve(identity));
      const ctx = fake.context();
      await start(fake, ctx);
      secondaryFailure = true;
      identity = nextIdentity;
      await fake.command('statusline', 'reload', ctx);
      await vi.advanceTimersByTimeAsync(0);

      expect(controller.store.state.git).toMatchObject({ branch: 'main', added, stashes });
    },
  );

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
