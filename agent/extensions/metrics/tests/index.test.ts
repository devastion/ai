import { afterEach, describe, expect, it, vi } from 'vitest';

import { createHarness } from './fake-pi.ts';

async function bashCall(h: ReturnType<typeof createHarness>, id: string, command: string): Promise<void> {
  await h.emit('tool_execution_start', { toolCallId: id, toolName: 'bash', args: { command } });
  await h.emit('tool_execution_end', {
    toolCallId: id,
    toolName: 'bash',
    result: { content: [{ type: 'text', text: 'out' }] },
    isError: false,
    durationMs: 7,
  });
}

describe('metrics extension', () => {
  it('records a bash call with only the first word and subcommand', async () => {
    const h = createHarness();
    await h.emit('session_start');
    await bashCall(h, 'c1', 'npm test -- auth --watch=false');
    await h.emit('session_shutdown');
    const tool = h.written().find((r) => r['type'] === 'tool');

    expect(tool).toMatchObject({ cmd: 'npm', sub: 'test', project: 'my-proj', session: 'sess-1' });
    expect(JSON.stringify(h.written())).not.toContain('auth');
  });

  it('records a skill read', async () => {
    const h = createHarness();
    await h.emit('session_start');
    const args = { path: 'agent/skills/code/bug-fix/SKILL.md' };
    await h.emit('tool_execution_start', { toolCallId: 'r', toolName: 'read', args });
    await h.emit('tool_execution_end', { toolCallId: 'r', toolName: 'read', result: {}, isError: false });
    await h.emit('session_shutdown');

    expect(h.written().find((r) => r['type'] === 'skill')).toMatchObject({ skill: 'bug-fix' });
  });

  it('records metrics/event/v1 with long values cut', async () => {
    const h = createHarness();
    await h.emit('session_start');
    h.core.events.emit('metrics/event/v1', { ext: 'guard', name: 'decision', data: { ruleId: 'y'.repeat(300) } });
    await h.emit('session_shutdown');
    const record = h.written().find((r) => r['type'] === 'ext');

    expect(record?.['data']).toMatchObject({ ruleId: 'y'.repeat(100) });
  });

  it('records a run, usage and compactions; flushes on shutdown to today’s file', async () => {
    const h = createHarness();
    await h.emit('session_start');
    await h.emit('agent_start');
    h.clock.time = new Date('2026-05-10T12:00:05Z');
    await h.emit('message_end', {
      message: {
        role: 'assistant',
        model: 'm',
        usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost: { total: 0.1 } },
      },
    });
    await h.emit('turn_end');
    await h.emit('agent_settled', { aborted: false });
    await h.emit('session_compact', { reason: 'manual' });
    await h.emit('session_compact_failed', { reason: 'overflow' });

    expect(h.files.size).toBe(0);

    await h.emit('session_shutdown');

    expect([...h.files.keys()]).toStrictEqual(['/m/2026-05-10.jsonl']);

    const types = h.written().map((r) => r['type']);

    expect(types).toStrictEqual(['usage', 'run', 'compaction', 'compaction']);
    expect(h.written()[1]).toMatchObject({ durationMs: 5000, turns: 1, aborted: false, model: 'm', toolCalls: 0 });
  });

  it('shows observed message usage and coverage through /stats', async () => {
    const h = createHarness();
    await h.emit('session_start');
    await h.emit('message_end', {
      message: { role: 'assistant', provider: 'physical', model: 'm', usage: { input: 7, cost: { total: 0 } } },
    });
    await h.emit('message_end', { message: { role: 'assistant', provider: 'physical', model: 'm', usage: {} } });
    await h.core.command('stats', 'today', h.ctx);
    const text = h.notifications.at(-1)?.message ?? '';

    expect(text).toContain('Observed assistant usage by provider / model');
    expect(text).toMatch(/physical\s+m\s+2\s+7/u);
    expect(text).toContain('1/2');
    expect(h.written()[0]).toMatchObject({ provider: 'physical', model: 'm', costReported: true });

    await h.emit('session_shutdown');
  });

  it('keeps the buffer and warns once when the disk write fails', async () => {
    const h = createHarness({ failAppend: true });
    await h.emit('session_start');
    await bashCall(h, 'c1', 'git status');
    await h.emit('session_shutdown');
    await h.emit('session_start');
    await bashCall(h, 'c2', 'git log');
    await h.emit('session_shutdown');
    await h.emit('session_shutdown');

    expect(h.notifications.filter((n) => n.type === 'warning')).toHaveLength(2);

    h.failing.value = false;
    await h.emit('session_shutdown');

    expect(h.written()).toHaveLength(2);
  });

  it('prunes old files on session_start', async () => {
    const files = new Map([
      ['/m/2026-01-01.jsonl', ''],
      ['/m/2026-05-09.jsonl', ''],
      ['/m/other.txt', ''],
    ]);
    const h = createHarness({ files });
    await h.emit('session_start');

    expect(h.unlinked).toStrictEqual(['/m/2026-01-01.jsonl']);
  });

  it('records nothing when disabled', async () => {
    const h = createHarness({ enabled: false });
    await h.emit('session_start');
    await bashCall(h, 'c1', 'git status');
    await h.emit('session_shutdown');

    expect(h.written()).toStrictEqual([]);
  });

  it('prints /stats from the files, skipping a malformed line', async () => {
    const skill = {
      v: 1,
      t: '2026-05-10T09:00:00.000Z',
      session: 'x',
      project: 'my-proj',
      type: 'skill',
      skill: 'bug-fix',
    };
    const files = new Map([['/m/2026-05-10.jsonl', `${JSON.stringify(skill)}\ngarbage\n`]]);
    const h = createHarness({ files, skills: ['bug-fix', 'never-read'] });
    await h.emit('session_start');
    await h.core.command('stats', 'today', h.ctx);
    const text = h.notifications.at(-1)?.message ?? '';

    expect(text).toContain('Stats: today, my-proj');
    expect(text).toContain('bug-fix  1');

    const zero = text.split('\n').filter((line) => line.includes('never-read'));

    expect(zero).toHaveLength(1);
    expect(text.split('\n').filter((line) => line.includes('bug-fix') && line.includes('never-read'))).toStrictEqual(
      [],
    );

    await h.core.command('stats', 'export', h.ctx);

    expect(h.notifications.at(-1)?.message).toBe('/m');
  });

  it('warns about an unknown range', async () => {
    const h = createHarness();
    await h.emit('session_start');
    await h.core.command('stats', 'yesterday all', h.ctx);
    const warnings = h.notifications.filter((n) => n.type === 'warning' && n.message.includes('yesterday'));

    expect(warnings).toHaveLength(1);
  });

  it('prints /stats to stdout when there is no UI', async () => {
    const log = vi.spyOn(console, 'log').mockReturnValue();
    try {
      const h = createHarness({ hasUI: false, skills: ['never-read'] });
      await h.emit('session_start');
      await h.core.command('stats', 'today', h.ctx);

      expect(h.notifications).toHaveLength(0);
      expect(String(log.mock.calls.at(-1)?.[0])).toContain('Stats: today');
    } finally {
      log.mockRestore();
    }
  });

  it('records subagents from lifecycle events only', async () => {
    const h = createHarness();
    await h.emit('session_start');
    h.core.events.emit('subagents:completed', { id: '1', type: 'planner', status: 'completed', durationMs: 5 });
    h.core.events.emit('subagents:failed', { id: '2', type: 'planner', status: 'error', durationMs: 6 });
    await h.emit('session_shutdown');
    const records = h.written().filter((r) => r['type'] === 'subagent');

    expect(records.map((r) => r['status'])).toStrictEqual(['completed', 'error']);
  });

  it('keeps one run across a retried agent_start', async () => {
    const h = createHarness();
    await h.emit('session_start');
    await h.emit('agent_start');
    await h.emit('turn_end');
    h.clock.time = new Date('2026-05-10T12:00:04Z');
    await h.emit('agent_start');
    await h.emit('turn_end');
    await h.emit('agent_settled', { aborted: false });
    await h.emit('session_shutdown');

    expect(h.written().find((r) => r['type'] === 'run')).toMatchObject({ turns: 2, durationMs: 4000 });
  });

  it('prunes even when disabled', async () => {
    const h = createHarness({ enabled: false, files: new Map([['/m/2026-01-01.jsonl', '']]) });
    await h.emit('session_start');

    expect(h.unlinked).toStrictEqual(['/m/2026-01-01.jsonl']);
  });

  it('does not start the timer or subscriptions when shutdown ran during session_start', async () => {
    const h = createHarness();
    const starting = h.emit('session_start');
    await h.emit('session_shutdown');
    await starting;
    h.core.events.emit('metrics/event/v1', { ext: 'a', name: 'b' });
    await h.emit('session_shutdown');

    expect(h.written()).toStrictEqual([]);
  });

  it('splits a flush by each record’s own day', async () => {
    const h = createHarness();
    await h.emit('session_start');
    h.clock.time = new Date(2026, 4, 10, 23, 59, 59);
    await h.emit('session_compact', { reason: 'manual' });
    h.clock.time = new Date(2026, 4, 11, 0, 0, 1);
    await h.emit('session_compact', { reason: 'manual' });
    await h.emit('session_shutdown');

    expect([...h.files.keys()].toSorted()).toStrictEqual(['/m/2026-05-10.jsonl', '/m/2026-05-11.jsonl']);
  });

  describe('flush timer', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('flushes every 5 seconds without waiting for shutdown', async () => {
      vi.useFakeTimers();
      const h = createHarness();
      await h.emit('session_start');
      await h.emit('session_compact', { reason: 'manual' });

      expect(h.files.size).toBe(0);

      await vi.advanceTimersByTimeAsync(5000);

      expect(h.written()).toHaveLength(1);

      await h.emit('session_shutdown');
      await vi.advanceTimersByTimeAsync(10_000);

      expect(h.written()).toHaveLength(1);
    });
  });
});
