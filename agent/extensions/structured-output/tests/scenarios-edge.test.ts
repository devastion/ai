import { describe, expect, it } from 'vitest';

import { started, VALID_SUMMARY } from './fake-pi.ts';
import type { Harness } from './fake-pi.ts';

const OUT = '/repo/out.json';

function active(h: Harness): 'on' | 'off' {
  return h.core.activeTools.includes('structured_output') ? 'on' : 'off';
}

function branchEntry(name?: string): unknown {
  return { type: 'custom', customType: 'structured-output:schema', data: { name } };
}

async function withSummary(options: Parameters<typeof started>[0] = {}): Promise<Harness> {
  const h = await started({ ...options, flags: { schema: 'summary', ...options.flags } });
  await h.prompt();
  return h;
}

describe('structured-output edge cases', () => {
  it('keeps the first valid result when a later call arrives', async () => {
    const h = await withSummary({ flags: { 'structured-out': 'out.json' } });
    await h.call(VALID_SUMMARY);
    const second = await h.call({ ...VALID_SUMMARY, headline: 'other' }, 'c2');

    expect({ terminate: second['terminate'] }).toStrictEqual({ terminate: true });
    expect(JSON.stringify(second['content'])).toContain('already recorded');

    await h.settled();

    expect(h.written(OUT)).toMatchObject({ ok: true, value: { headline: 'h' } });
  });

  it('writes an aborted outcome and sends no reminder', async () => {
    const h = await withSummary({ flags: { 'structured-out': 'out.json' } });

    await expect(h.beforeSettle('aborted')).resolves.toBeUndefined();

    await h.settled(true);

    expect(h.written(OUT)).toStrictEqual({ ok: false, schema: 'summary', error: 'aborted' });
    expect(h.notifications.filter((n) => n.type === 'error')).toStrictEqual([]);
  });

  it('applies --schema on startup only and otherwise follows the branch', async () => {
    const resumed = await started({ flags: { schema: 'summary' }, branch: [branchEntry()] });

    expect(active(resumed)).toBe('on');

    await resumed.core.command('schema', 'off', resumed.ctx());
    await resumed.start('resume');

    expect(active(resumed)).toBe('off');

    const noFlag = await started({ branch: [branchEntry('summary')] });

    expect(active(noFlag)).toBe('on');
  });

  it('warns and stays off when the branch names a schema that no longer exists', async () => {
    const h = await started({ branch: [branchEntry('gone')] });

    expect(active(h)).toBe('off');
    expect(h.messages().at(-1)).toContain('gone');
  });

  it('re-registers the tool inactive; only setActiveTools activates it', async () => {
    const h = await started();
    await h.command('summary');

    expect(h.registrations.length).toBeGreaterThan(1);
    expect(h.registrations.map((tool) => tool.defaultActive)).toStrictEqual(h.registrations.map(() => false));
    expect(h.core.activeTools).toStrictEqual(['structured_output']);
  });

  it('fails after three rejected calls without a reminder', async () => {
    const h = await withSummary({ flags: { 'structured-out': 'out.json' } });
    for (let i = 0; i < 3; i += 1) {
      await h.end(true);
    }

    await expect(h.beforeSettle()).resolves.toBeUndefined();

    await h.settled();

    expect(h.written(OUT)).toStrictEqual({
      ok: false,
      schema: 'summary',
      error: 'structured_output was not called (3 rejected calls)',
    });
  });

  it('starts a new run only for user messages and re-activates the tool', async () => {
    const h = await withSummary();
    await h.end(true);
    await h.end(true);
    await h.end(true);

    expect(active(h)).toBe('off');

    await h.core.emit('before_agent_start', { messageType: 'custom' }, h.ctx());

    expect(active(h)).toBe('off');

    await h.prompt();

    expect(active(h)).toBe('on');
  });

  it('does nothing at settle when no schema was selected', async () => {
    const h = await started({ flags: { 'structured-out': 'out.json' } });
    await h.prompt();

    await expect(h.beforeSettle()).resolves.toBeUndefined();

    await h.settled();

    expect(h.writes.size).toBe(0);
  });

  it('reports a failed --schema and writes nothing for a missing file', async () => {
    const h = await started({ flags: { schema: 'missing.json' } });

    expect(h.notifications.at(-1)).toMatchObject({ type: 'error' });
    expect(active(h)).toBe('off');
    expect([...h.writes.keys()]).toStrictEqual([]);
  });
});
