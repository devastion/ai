import { describe, expect, it } from 'vitest';

import { aggregate, filterRecords } from '../src/aggregate.ts';
import { formatStats } from '../src/format.ts';
import type { MetricsRecord } from '../src/record.ts';
import { createHarness } from './fake-pi.ts';

describe('streamed stats filtering', () => {
  it('preserves session, project, timestamp and known-skill results', async () => {
    const base = { v: 1 as const, type: 'skill', session: 'sess-1', project: 'my-proj' };
    const records: MetricsRecord[] = [
      { ...base, t: '2026-05-10T09:00:00.000Z', skill: 'kept' },
      { ...base, t: '2026-05-09T23:59:59.000Z', skill: 'old' },
      { ...base, t: 'invalid', skill: 'invalid' },
      { ...base, t: '2026-05-10T10:00:00.000Z', project: 'other', skill: 'other' },
      { ...base, t: '2026-05-10T10:00:00.000Z', session: 'other', skill: 'session' },
    ];
    const files = new Map([['/m/2026-05-10.jsonl', `${records.map((record) => JSON.stringify(record)).join('\n')}\n`]]);
    const skills = ['kept', 'old', 'invalid', 'other', 'session', 'unread'];
    const h = createHarness({ files, skills });
    await h.emit('session_start');
    await h.core.command('stats', 'session', h.ctx);
    const sessionRecords = filterRecords(records, { session: 'sess-1', project: 'my-proj' });
    const sessionStats = aggregate(sessionRecords, skills);

    expect(h.notifications.at(-1)?.message).toBe(formatStats(sessionStats, 'Stats: session, my-proj'));

    await h.core.command('stats', 'today', h.ctx);
    const todayRecords = filterRecords(records, { since: new Date(2026, 4, 10), project: 'my-proj' });
    const todayStats = aggregate(todayRecords, skills);

    expect(h.notifications.at(-1)?.message).toBe(formatStats(todayStats, 'Stats: today, my-proj'));
  });
});
