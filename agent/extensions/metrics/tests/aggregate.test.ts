import { describe, expect, it } from 'vitest';

import { aggregate, filterRecords, median, percentile } from '../src/aggregate.ts';
import type { MetricsRecord } from '../src/record.ts';

function rec(type: string, fields: Record<string, unknown> = {}, t = '2026-05-10T10:00:00.000Z'): MetricsRecord {
  return { v: 1, t, session: 's1', project: 'p', type, ...fields };
}

function ext(extName: string, name: string, data: Record<string, unknown> = {}): MetricsRecord {
  return rec('ext', { ext: extName, name, data });
}

const fixture: MetricsRecord[] = [
  rec('run', { durationMs: 1000, turns: 2, aborted: false }),
  rec('run', { durationMs: 3000, turns: 4, aborted: true }),
  rec('run', { durationMs: 5000, turns: 6, aborted: false }),
  rec('usage', { input: 100, output: 10, cacheRead: 700, cacheWrite: 200, cost: 0.5 }),
  rec('usage', { input: 100, output: 20, cacheRead: 0, cacheWrite: 0, cost: 0.25 }),
  rec('tool', { tool: 'bash', cmd: 'git', isError: false, durationMs: 10 }),
  rec('tool', { tool: 'bash', cmd: 'git', isError: true, durationMs: 30 }),
  rec('tool', { tool: 'bash', cmd: 'npm', isError: false, durationMs: 20 }),
  rec('tool', { tool: 'read', isError: false, durationMs: 4 }),
  rec('skill', { skill: 'bug-fix' }),
  rec('skill', { skill: 'bug-fix' }),
  rec('subagent', { agent: 'implementer', durationMs: 100, status: 'done' }),
  rec('subagent', { agent: 'implementer', durationMs: 300, status: 'blocked' }),
  ext('guard', 'decision', { decision: 'deny' }),
  ext('guard', 'decision', { decision: 'allow' }),
  ext('guard', 'decision', { decision: 'deny' }),
  ext('loop-guard', 'signal'),
  ext('loop-guard', 'stop'),
  ext('verify-gate', 'result', { passed: true, round: 0 }),
  ext('verify-gate', 'result', { passed: false, round: 2 }),
  ext('edit-safety', 'block'),
  ext('redact', 'count', { kind: 'key', n: 3 }),
  ext('redact', 'count', { kind: 'key', n: 2 }),
];

describe('aggregate', () => {
  const stats = aggregate(fixture, ['bug-fix', 'zeta', 'alpha']);

  it('summarises runs', () => {
    expect(stats.runs).toStrictEqual({
      count: 3,
      medianMs: 3000,
      p90Ms: 5000,
      abortedPct: (1 / 3) * 100,
      medianTurns: 4,
    });
  });

  it('summarises cost, cache hit rate and cost per run', () => {
    expect(stats.cost.total).toBeCloseTo(0.75);
    expect(stats.cost.input).toBe(200);
    expect(stats.cost.output).toBe(30);
    expect(stats.cost.cacheHitRate).toBeCloseTo(700 / 1100);
    expect(stats.cost.perRun).toBeCloseTo(0.25);
  });

  it('summarises tools and bash commands', () => {
    expect(stats.tools[0]).toStrictEqual({ tool: 'bash', calls: 3, errorRate: 1 / 3, medianMs: 20 });
    expect(stats.bash).toStrictEqual([
      { cmd: 'git', calls: 2, errorRate: 0.5 },
      { cmd: 'npm', calls: 1, errorRate: 0 },
    ]);
  });

  it('lists skill reads and skills with zero reads', () => {
    expect(stats.skills).toStrictEqual([{ skill: 'bug-fix', reads: 2 }]);
    expect(stats.unreadSkills).toStrictEqual(['alpha', 'zeta']);
  });

  it('summarises subagents', () => {
    expect(stats.subagents).toStrictEqual([{ agent: 'implementer', runs: 2, medianMs: 200, blockedRate: 0.5 }]);
  });

  it('summarises interventions', () => {
    expect(stats.interventions).toStrictEqual({
      guardDecisions: { deny: 2, allow: 1 },
      loopSignals: 1,
      loopStops: 1,
      verifyResults: 2,
      verifyPassRate: 0.5,
      verifyMeanRounds: 1,
      editBlocks: 1,
      redactions: 5,
    });
  });

  it('handles no data', () => {
    const empty = aggregate([]);

    expect(empty.runs.count).toBe(0);
    expect(empty.cost.cacheHitRate).toBe(0);
    expect(median([])).toBe(0);
    expect(percentile([], 0.9)).toBe(0);
  });

  it('filters by time, session and project', () => {
    const records = [
      rec('run', {}, '2026-05-01T00:00:00.000Z'),
      { ...rec('run'), session: 's2' },
      { ...rec('run'), project: 'other' },
      rec('run'),
    ];

    expect(filterRecords(records, { since: new Date('2026-05-05T00:00:00Z') })).toHaveLength(3);
    expect(filterRecords(records, { session: 's2' })).toHaveLength(1);
    expect(filterRecords(records, { project: 'p' })).toHaveLength(3);
    expect(filterRecords(records, {})).toHaveLength(4);
  });
});
