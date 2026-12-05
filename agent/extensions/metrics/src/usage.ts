import type { Stats } from './aggregate.ts';
import type { MetricsRecord } from './record.ts';

function identity(value: unknown): string {
  return typeof value === 'string' && value.trim() !== '' ? value : 'unknown';
}

function num(record: MetricsRecord, key: string): number {
  const value = record[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function costState(cost: unknown, reported: unknown): 'reported' | 'missing' | 'ambiguous' {
  if (typeof cost !== 'number' || !Number.isFinite(cost) || cost < 0) {
    return 'missing';
  }
  if (reported === true || (reported === undefined && cost > 0)) {
    return 'reported';
  }
  return reported === undefined && cost === 0 ? 'ambiguous' : 'missing';
}

export function usageByModel(records: readonly MetricsRecord[]): Stats['usageByModel'] {
  const groups = new Map<string, Stats['usageByModel'][number]>();
  for (const record of records) {
    const p = identity(record['provider']);
    const m = identity(record['model']);
    const key = JSON.stringify([p, m]);
    const group = groups.get(key) ?? {
      provider: p,
      model: m,
      responses: 0,
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      reportedCost: 0,
      reported: 0,
      missing: 0,
      ambiguous: 0,
    };
    group.responses += 1;
    group.input += num(record, 'input');
    group.output += num(record, 'output');
    group.cacheRead += num(record, 'cacheRead');
    group.cacheWrite += num(record, 'cacheWrite');
    const { cost, costReported } = record;
    const state = costState(cost, costReported);
    group[state] += 1;
    if (state === 'reported' && typeof cost === 'number') {
      group.reportedCost += cost;
    }
    groups.set(key, group);
  }
  return [...groups.values()].toSorted(
    (a, b) => a.provider.localeCompare(b.provider) || a.model.localeCompare(b.model),
  );
}
