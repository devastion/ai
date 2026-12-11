import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isJsonObject } from '@devastion/harness';
import type { EvalResult, Variant } from './run.ts';

const HISTORY_DIR = join(import.meta.dirname, '..', 'history');
export const EVAL_DIR = join(import.meta.dirname, '..', '.eval');
const MAX_ENTRIES_PER_MODEL = 5;
const TRIGGER_THRESHOLD = 0.5;
const SHA_LENGTH = 7;

interface Spread {
  mean: number;
  stddev: number;
}

interface CaseSummary {
  checks: Record<string, boolean>;
  assertions: Record<string, boolean>;
}

interface VariantSummary {
  passRate: Spread;
  tokens: Spread;
  durationMs: Spread;
  cost: number;
  cases: Record<string, CaseSummary>;
}

export interface HistoryEntry {
  date: string;
  runId: string;
  sha: string;
  dirty: boolean;
  agent: string;
  provider: string;
  model: string;
  runs: number;
  skillHash: string;
  evalsHash: string;
  variants: Record<Variant, VariantSummary>;
  triggers?: { train: number; validation: number };
  errored?: number;
}

export interface SkillHistory {
  skill: string;
  entries: Array<HistoryEntry>;
}

const sum = (values: ReadonlyArray<number>): number =>
  values.reduce((total, value) => total + value, 0);

function spread(values: ReadonlyArray<number>): Spread {
  if (values.length === 0) {
    return { mean: 0, stddev: 0 };
  }
  const mean = sum(values) / values.length;
  const variance = sum(values.map((v) => (v - mean) ** 2)) / values.length;
  return { mean, stddev: Math.sqrt(variance) };
}

export function isErrored(result: EvalResult): boolean {
  return result.errored === true || result.usage.totalTokens === 0;
}

function caseId(result: EvalResult): string {
  return result.case.slice(`${result.skill}-`.length);
}

function summariseVariant(results: ReadonlyArray<EvalResult>): VariantSummary {
  const runNumbers = [...new Set(results.map((r) => r.run))].toSorted(
    (a, b) => a - b,
  );
  const perRun = runNumbers.map((run) => results.filter((r) => r.run === run));
  const cases: Record<string, CaseSummary> = {};
  for (const result of results) {
    const entry = (cases[caseId(result)] ??= { checks: {}, assertions: {} });
    for (const check of result.checks) {
      entry.checks[check.name] =
        (entry.checks[check.name] ?? true) && check.pass;
    }
    for (const assertion of result.assertions) {
      entry.assertions[assertion.text] =
        (entry.assertions[assertion.text] ?? true) && assertion.passed;
    }
  }
  return {
    passRate: spread(
      perRun.map((group) => group.filter((r) => r.pass).length / group.length),
    ),
    tokens: spread(
      perRun.map((group) => sum(group.map((r) => r.usage.totalTokens))),
    ),
    durationMs: spread(
      perRun.map((group) => sum(group.map((r) => r.durationMs))),
    ),
    cost:
      sum(results.map((r) => r.usage.cost + r.judgeUsage.cost)) /
      Math.max(1, runNumbers.length),
    cases,
  };
}

function summariseTriggers(
  results: ReadonlyArray<EvalResult>,
): HistoryEntry['triggers'] {
  const byQuery = Map.groupBy(results, (r) => r.case);
  const accuracy = (split: 'train' | 'validation'): number => {
    const queries = [...byQuery.values()].filter(
      (group) => group[0]?.trigger?.split === split,
    );
    const correct = queries.filter((group) => {
      const rate =
        group.filter((r) => r.trigger?.triggered).length / group.length;
      return rate >= TRIGGER_THRESHOLD === group[0]?.trigger?.shouldTrigger;
    });
    return queries.length === 0 ? 0 : correct.length / queries.length;
  };
  return results.length === 0
    ? undefined
    : { train: accuracy('train'), validation: accuracy('validation') };
}

function isEvalResult(value: unknown): value is EvalResult {
  return (
    isJsonObject(value) &&
    typeof value.case === 'string' &&
    typeof value.run === 'number' &&
    Array.isArray(value.checks) &&
    Array.isArray(value.assertions)
  );
}

export function readResults(runDir: string): Array<EvalResult> {
  if (!existsSync(runDir)) {
    return [];
  }
  return readdirSync(runDir)
    .filter((name) => name.endsWith('.json'))
    .flatMap((name) => {
      const value: unknown = JSON.parse(
        readFileSync(join(runDir, name), 'utf8'),
      );
      return isEvalResult(value) ? [value] : [];
    });
}

function git(args: ReadonlyArray<string>): string {
  try {
    return execFileSync('git', [...args], { encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

export function summarise(
  runId: string,
  results: ReadonlyArray<EvalResult>,
  date = new Date(),
): Map<string, HistoryEntry> {
  const entries = new Map<string, HistoryEntry>();
  const bySkill = Map.groupBy(
    results.filter((r) => r.skill !== undefined),
    (r) => r.skill ?? '',
  );
  for (const [skill, all] of bySkill) {
    const group = all.filter((r) => !isErrored(r));
    const errored = all.length - group.length;
    const first = group[0];
    if (!first) {
      continue;
    }
    const caseResults = group.filter((r) => r.variant && !r.trigger);
    const variantSummary = (variant: Variant): VariantSummary =>
      summariseVariant(caseResults.filter((r) => r.variant === variant));
    entries.set(skill, {
      date: date.toISOString(),
      runId,
      sha: git(['rev-parse', `--short=${SHA_LENGTH}`, 'HEAD']),
      dirty: git(['status', '--porcelain']) !== '',
      agent: first.agent,
      provider: first.provider,
      model: first.model,
      runs: Math.max(...group.map((r) => r.run)),
      skillHash: first.skillHash ?? '',
      evalsHash: first.evalsHash ?? '',
      variants: {
        with_skill: variantSummary('with_skill'),
        without_skill: variantSummary('without_skill'),
      },
      ...(summariseTriggers(group.filter((r) => r.trigger)) && {
        triggers: summariseTriggers(group.filter((r) => r.trigger)),
      }),
      ...(errored > 0 && { errored }),
    });
  }
  return entries;
}

function isHistoryEntry(value: unknown): value is HistoryEntry {
  return (
    isJsonObject(value) &&
    typeof value.date === 'string' &&
    typeof value.provider === 'string' &&
    typeof value.model === 'string' &&
    isJsonObject(value.variants)
  );
}

function readHistory(skill: string, dir = HISTORY_DIR): SkillHistory {
  const file = join(dir, `${skill}.json`);
  if (!existsSync(file)) {
    return { skill, entries: [] };
  }
  const value: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (!isJsonObject(value) || !Array.isArray(value.entries)) {
    throw new Error(`${file} is not a skill history file`);
  }
  const entries: ReadonlyArray<unknown> = value.entries;
  return { skill, entries: entries.filter(isHistoryEntry) };
}

export async function appendHistory(
  skill: string,
  entry: HistoryEntry,
  dir = HISTORY_DIR,
): Promise<SkillHistory> {
  const history = readHistory(skill, dir);
  const key = (e: HistoryEntry): string => `${e.provider}/${e.model}`;
  const others = history.entries.filter((e) => key(e) !== key(entry));
  const same = [
    ...history.entries.filter((e) => key(e) === key(entry)),
    entry,
  ].slice(-MAX_ENTRIES_PER_MODEL);
  const updated: SkillHistory = {
    skill,
    entries: [...others, ...same].toSorted((a, b) =>
      a.date.localeCompare(b.date),
    ),
  };
  await mkdir(dir, { recursive: true });
  await writeFile(
    join(dir, `${skill}.json`),
    `${JSON.stringify(updated, null, 2)}\n`,
  );
  return updated;
}
