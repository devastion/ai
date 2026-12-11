import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isJsonObject, resolveAgent } from '@devastion/harness';
import type {
  Benchmark,
  Stats,
} from '../skill-creator/scripts/aggregate-benchmark.ts';
import { isConfigSummary } from '../skill-creator/scripts/aggregate-benchmark.ts';
import type {
  EvalItem,
  EvalOutput,
} from '../skill-creator/scripts/run-eval.ts';
import { settings } from './settings.ts';
import { hashEvals, hashSkill } from './skill-cases.ts';

const HISTORY_DIR = join(import.meta.dirname, '..', 'history');
const MAX_ENTRIES_PER_MODEL = 5;
const SHA_LENGTH = 7;

export interface ConfigurationSummary {
  pass_rate: Stats;
  time_seconds: Stats;
  tokens: Stats;
  cost: number;
}

export interface BenchmarkHistory {
  iteration: string;
  baseline: string;
  runs_per_configuration: number;
  configurations: Record<string, ConfigurationSummary>;
  evals: Record<string, Record<string, number>>;
}

export interface Score {
  passed: number;
  total: number;
}

export interface TriggerHistory {
  train: Score;
  validation: Score;
}

export interface HistoryEntry {
  date: string;
  sha: string;
  dirty: boolean;
  agent: string;
  provider: string;
  model: string;
  skillHash: string;
  evalsHash: string;
  benchmark?: BenchmarkHistory;
  triggers?: TriggerHistory;
  errored?: number;
}

export interface SkillHistory {
  skill: string;
  entries: Array<HistoryEntry>;
}

function git(args: ReadonlyArray<string>): string {
  try {
    return execFileSync('git', [...args], { encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

function baseEntry(skillPath: string, agent: string): HistoryEntry {
  const s = settings();
  return {
    date: new Date().toISOString(),
    sha: git(['rev-parse', `--short=${SHA_LENGTH}`, 'HEAD']),
    dirty: git(['status', '--porcelain']) !== '',
    agent,
    provider: s.provider,
    model: s.model,
    skillHash: hashSkill(skillPath),
    evalsHash: hashEvals(skillPath),
  };
}

const kindOf = (entry: HistoryEntry): string =>
  entry.benchmark ? 'benchmark' : 'triggers';

function isHistoryEntry(value: unknown): value is HistoryEntry {
  return (
    isJsonObject(value) &&
    typeof value.date === 'string' &&
    typeof value.provider === 'string' &&
    typeof value.model === 'string' &&
    (isJsonObject(value.benchmark) || isJsonObject(value.triggers))
  );
}

function readHistory(skill: string, dir: string): SkillHistory {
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
  const key = (e: HistoryEntry): string =>
    `${kindOf(e)}/${e.provider}/${e.model}`;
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

export function benchmarkHistory(
  benchmark: Benchmark,
  options: {
    iteration: string;
    baseline: string;
    costs: Record<string, number>;
  },
): BenchmarkHistory {
  const configurations: Record<string, ConfigurationSummary> = {};
  for (const [config, summary] of Object.entries(benchmark.run_summary)) {
    if (isConfigSummary(summary)) {
      configurations[config] = {
        pass_rate: summary.pass_rate,
        time_seconds: summary.time_seconds,
        tokens: summary.tokens,
        cost: options.costs[config] ?? 0,
      };
    }
  }
  const evals: Record<string, Record<string, number>> = {};
  const groups = Map.groupBy(
    benchmark.runs,
    (run) => `${run.eval_id}\0${run.configuration}`,
  );
  for (const runs of groups.values()) {
    const first = runs[0];
    const byConfig = (evals[String(first.eval_id)] ??= {});
    byConfig[first.configuration] =
      runs.reduce((sum, run) => sum + run.result.pass_rate, 0) / runs.length;
  }
  return {
    iteration: options.iteration,
    baseline: options.baseline,
    runs_per_configuration: benchmark.metadata.runs_per_configuration,
    configurations,
    evals,
  };
}

export async function appendBenchmarkHistory(options: {
  skill: string;
  skillPath: string;
  agent: string;
  benchmark: BenchmarkHistory;
  errored: number;
}): Promise<void> {
  await appendHistory(options.skill, {
    ...baseEntry(options.skillPath, options.agent),
    benchmark: options.benchmark,
    ...(options.errored > 0 && { errored: options.errored }),
  });
}

export function triggerHistory(
  evalSet: ReadonlyArray<EvalItem>,
  output: EvalOutput,
): TriggerHistory {
  const validation = new Set(
    evalSet.flatMap((item) =>
      item.split === 'validation' ? [item.query] : [],
    ),
  );
  const score = (inValidation: boolean): Score => {
    const results = output.results.filter(
      (r) => r.runs > 0 && validation.has(r.query) === inValidation,
    );
    return {
      passed: results.filter((r) => r.pass).length,
      total: results.length,
    };
  };
  return { train: score(false), validation: score(true) };
}

export async function appendTriggerHistory(options: {
  skill: string;
  skillPath: string;
  evalSet: ReadonlyArray<EvalItem>;
  output: EvalOutput;
}): Promise<void> {
  await appendHistory(options.skill, {
    ...baseEntry(options.skillPath, resolveAgent(settings().agent).name),
    triggers: triggerHistory(options.evalSet, options.output),
    ...(options.output.summary.errored !== undefined && {
      errored: options.output.summary.errored,
    }),
  });
}
