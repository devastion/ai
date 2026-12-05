/* oxlint-disable eslint/no-magic-numbers -- statistics: percent, halves and one summary of every record type */
import { isRecord } from '@devastion/pi-lib';

import type { MetricsRecord } from './record.ts';
import { usageByModel } from './usage.ts';

/** Records to stats (metrics spec §6). Pure. */

export type Range = 'today' | 'week' | 'month' | 'session';

export type Filter = {
  /** Keep records at or after this time. */
  readonly since?: Date | undefined;
  readonly session?: string | undefined;
  /** `undefined` keeps every project. */
  readonly project?: string | undefined;
};

export type Stats = {
  readonly runs: {
    count: number;
    medianMs: number;
    p90Ms: number;
    abortedPct: number;
    medianTurns: number;
  };
  readonly cost: {
    total: number;
    input: number;
    output: number;
    cacheHitRate: number;
    perRun: number;
  };
  readonly usageByModel: Array<{
    provider: string;
    model: string;
    responses: number;
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    reportedCost: number;
    reported: number;
    missing: number;
    ambiguous: number;
  }>;
  readonly tools: Array<{ tool: string; calls: number; errorRate: number; medianMs: number }>;
  readonly bash: Array<{ cmd: string; calls: number; errorRate: number }>;
  readonly skills: Array<{ skill: string; reads: number }>;
  /** Known skills with no read in the range. */
  readonly unreadSkills: string[];
  readonly subagents: Array<{
    agent: string;
    runs: number;
    medianMs: number;
    blockedRate: number;
  }>;
  readonly interventions: {
    guardDecisions: Record<string, number>;
    loopSignals: number;
    loopStops: number;
    verifyResults: number;
    verifyPassRate: number;
    verifyMeanRounds: number;
    editBlocks: number;
    redactions: number;
  };
};

const TOP_BASH = 10;
const P90 = 0.9;

export function makeRecordFilter(filter: Filter): (record: MetricsRecord) => boolean {
  const since = filter.since?.getTime();
  return (record) => {
    if (filter.session !== undefined && record.session !== filter.session) {
      return false;
    }
    if (filter.project !== undefined && record.project !== filter.project) {
      return false;
    }
    if (since !== undefined) {
      const time = Date.parse(record.t);
      return Number.isFinite(time) && time >= since;
    }
    return true;
  };
}

export function filterRecords(records: readonly MetricsRecord[], filter: Filter): MetricsRecord[] {
  return records.filter(makeRecordFilter(filter));
}

function num(record: MetricsRecord, key: string): number {
  const value = record[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function str(record: MetricsRecord, key: string): string | undefined {
  const value = record[key];
  return typeof value === 'string' ? value : undefined;
}

/** Nearest-rank percentile; 0 for no values. */
export function percentile(values: readonly number[], fraction: number): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = values.toSorted((a, b) => a - b);
  const rank = Math.ceil(fraction * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1] ?? 0;
}

export function median(values: readonly number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = values.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] ?? 0)
    : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

function rate(part: number, whole: number): number {
  return whole === 0 ? 0 : part / whole;
}

function groupBy(
  records: readonly MetricsRecord[],
  key: (record: MetricsRecord) => string | undefined,
): Map<string, MetricsRecord[]> {
  const groups = new Map<string, MetricsRecord[]>();
  for (const record of records) {
    const name = key(record);
    if (name !== undefined) {
      groups.set(name, [...(groups.get(name) ?? []), record]);
    }
  }
  return groups;
}

function ext(records: readonly MetricsRecord[], extName: string, name: string): MetricsRecord[] {
  return records.filter(
    (r) => r.type === 'ext' && str(r, 'ext') === extName && str(r, 'name') === name,
  );
}

function dataOf(record: MetricsRecord): Record<string, unknown> {
  const { data } = record;
  return isRecord(data) ? data : {};
}

function interventions(records: readonly MetricsRecord[]): Stats['interventions'] {
  const guardDecisions: Record<string, number> = {};
  for (const record of ext(records, 'guard', 'decision')) {
    const { decision } = dataOf(record);
    const key = typeof decision === 'string' ? decision : 'unknown';
    guardDecisions[key] = (guardDecisions[key] ?? 0) + 1;
  }
  const verify = ext(records, 'verify-gate', 'result');
  const passed = verify.filter((r) => dataOf(r)['passed'] === true).length;
  const rounds = verify.map((r) => {
    const { round } = dataOf(r);
    return typeof round === 'number' ? round : 0;
  });
  const redactions = ext(records, 'redact', 'count').reduce((sum, r) => {
    const { n } = dataOf(r);
    return sum + (typeof n === 'number' ? n : 0);
  }, 0);
  return {
    guardDecisions,
    loopSignals: ext(records, 'loop-guard', 'signal').length,
    loopStops: ext(records, 'loop-guard', 'stop').length,
    verifyResults: verify.length,
    verifyPassRate: rate(passed, verify.length),
    verifyMeanRounds: rate(
      rounds.reduce((a, b) => a + b, 0),
      rounds.length,
    ),
    editBlocks: ext(records, 'edit-safety', 'block').length,
    redactions,
  };
}

export function aggregate(
  records: readonly MetricsRecord[],
  knownSkills: readonly string[] = [],
): Stats {
  const runs = records.filter((r) => r.type === 'run');
  const usage = records.filter((r) => r.type === 'usage');
  function sum(key: string): number {
    return usage.reduce((total, r) => total + num(r, key), 0);
  }
  const cacheRead = sum('cacheRead');
  const cacheWrite = sum('cacheWrite');
  const input = sum('input');
  const totalCost = sum('cost');

  const tools = [
    ...groupBy(
      records.filter((r) => r.type === 'tool'),
      (r) => str(r, 'tool'),
    ),
  ]
    .map(([tool, group]) => ({
      tool,
      calls: group.length,
      errorRate: rate(group.filter((r) => r['isError'] === true).length, group.length),
      medianMs: median(group.map((r) => num(r, 'durationMs'))),
    }))
    .toSorted((a, b) => b.calls - a.calls || a.tool.localeCompare(b.tool));

  const bash = [
    ...groupBy(
      records.filter((r) => r.type === 'tool' && r['tool'] === 'bash'),
      (r) => str(r, 'cmd'),
    ),
  ]
    .map(([cmd, group]) => ({
      cmd,
      calls: group.length,
      errorRate: rate(group.filter((r) => r['isError'] === true).length, group.length),
    }))
    .toSorted((a, b) => b.calls - a.calls || a.cmd.localeCompare(b.cmd))
    .slice(0, TOP_BASH);

  const skills = [
    ...groupBy(
      records.filter((r) => r.type === 'skill'),
      (r) => str(r, 'skill'),
    ),
  ]
    .map(([skill, group]) => ({ skill, reads: group.length }))
    .toSorted((a, b) => b.reads - a.reads || a.skill.localeCompare(b.skill));
  const read = new Set(skills.map((s) => s.skill));

  const subagents = [
    ...groupBy(
      records.filter((r) => r.type === 'subagent'),
      (r) => str(r, 'agent'),
    ),
  ]
    .map(([agent, group]) => ({
      agent,
      runs: group.length,
      medianMs: median(group.map((r) => num(r, 'durationMs'))),
      blockedRate: rate(
        group.filter((r) => r['status'] === 'blocked' || r['status'] === 'partial').length,
        group.length,
      ),
    }))
    .toSorted((a, b) => b.runs - a.runs || a.agent.localeCompare(b.agent));

  return {
    runs: {
      count: runs.length,
      medianMs: median(runs.map((r) => num(r, 'durationMs'))),
      p90Ms: percentile(
        runs.map((r) => num(r, 'durationMs')),
        P90,
      ),
      abortedPct: rate(runs.filter((r) => r['aborted'] === true).length, runs.length) * 100,
      medianTurns: median(runs.map((r) => num(r, 'turns'))),
    },
    cost: {
      total: totalCost,
      input,
      output: sum('output'),
      cacheHitRate: rate(cacheRead, input + cacheRead + cacheWrite),
      perRun: rate(totalCost, runs.length),
    },
    usageByModel: usageByModel(usage),
    tools,
    bash,
    skills,
    unreadSkills: knownSkills.filter((skill) => !read.has(skill)).toSorted(),
    subagents,
    interventions: interventions(records),
  };
}
