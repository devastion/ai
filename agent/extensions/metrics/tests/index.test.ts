import { describe, expect, it } from 'vitest';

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

  it('prints /stats from the files, with zero-read skills', async () => {
    const files = new Map([
      [
        '/m/2026-05-10.jsonl',
        `${JSON.stringify({ v: 1, t: '2026-05-10T09:00:00.000Z', session: 'x', project: 'my-proj', type: 'skill', skill: 'bug-fix' })}\ngarbage\n`,
      ],
    ]);
    const h = createHarness({ files, skills: ['bug-fix', 'never-read'] });
    await h.emit('session_start');
    await h.core.command('stats', 'today', h.ctx);
    const text = h.notifications.at(-1)?.message ?? '';
    expect(text).toContain('Stats: today, my-proj');
    expect(text).toContain('bug-fix');
    expect(text).toContain('never-read');
    await h.core.command('stats', 'export', h.ctx);
    expect(h.notifications.at(-1)?.message).toBe('/m');
  });
});
