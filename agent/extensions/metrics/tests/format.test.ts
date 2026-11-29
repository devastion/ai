import { describe, expect, it } from 'vitest';

import { aggregate } from '../src/aggregate.ts';
import { duration, formatStats } from '../src/format.ts';
import type { MetricsRecord } from '../src/record.ts';

function rec(type: string, fields: Record<string, unknown>): MetricsRecord {
  return {
    v: 1,
    t: '2026-05-10T10:00:00.000Z',
    session: 's',
    project: 'p',
    type,
    ...fields,
  };
}

describe('format', () => {
  it('prints every section with aligned columns', () => {
    const stats = aggregate(
      [
        rec('run', { durationMs: 90_000, turns: 3, aborted: false }),
        rec('usage', { input: 1000, output: 5, cacheRead: 0, cacheWrite: 0, cost: 1.234 }),
        rec('tool', { tool: 'bash', cmd: 'git', isError: false, durationMs: 1500 }),
        rec('tool', { tool: 'read', isError: false, durationMs: 5 }),
        rec('subagent', { agent: 'implementer', durationMs: 100, status: 'blocked' }),
      ],
      ['unused-skill'],
    );
    const text = formatStats(stats, 'Stats: week, p');
    for (const title of [
      'Runs',
      'Cost and tokens',
      'Tools',
      'Top bash commands',
      'Skills',
      'Skills with zero reads',
      'Subagents',
      'Interventions',
    ]) {
      expect(text).toContain(`\n${title}\n`);
    }
    expect(text).toContain('1m30s');
    expect(text).toContain('$1.23');
    expect(text).toContain('unused-skill');
    const lines = text.split('\n');
    const bashLine = lines.find((l) => l.trim().startsWith('bash'));
    const readLine = lines.find((l) => l.trim().startsWith('read'));
    expect(bashLine?.length).toBe(readLine?.length);
  });

  it('prints placeholders for empty stats', () => {
    const text = formatStats(aggregate([]), 'Stats');
    expect(text).toContain('no reads');
    expect(text).toContain('n/a');
  });

  it('formats durations', () => {
    expect(duration(1500)).toBe('1.5s');
    expect(duration(125_000)).toBe('2m05s');
  });
});
