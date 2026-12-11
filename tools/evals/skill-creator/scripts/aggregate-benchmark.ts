#!/usr/bin/env node
import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { isJsonObject } from '@devastion/harness';
import type { JsonObject } from '@devastion/harness';
import {
  parseArgs,
  runMain,
  ScriptError,
} from '../../../../apps/agents/scripts/cli.ts';
import { userPath } from '../../src/paths.ts';

export interface Stats {
  mean: number;
  stddev: number;
  min: number;
  max: number;
}

export interface BenchmarkExpectation {
  text: string;
  passed: boolean;
  evidence?: string;
}

export interface RunResult {
  eval_id: number;
  eval_name?: string;
  run_number: number;
  pass_rate: number;
  passed: number;
  failed: number;
  total: number;
  time_seconds: number;
  tokens: number;
  tool_calls: number;
  errors: number;
  expectations: Array<BenchmarkExpectation>;
  notes: Array<string>;
}

export interface ConfigSummary {
  pass_rate: Stats;
  time_seconds: Stats;
  tokens: Stats;
}

export interface Delta {
  pass_rate: string;
  time_seconds: string;
  tokens: string;
}

export type RunSummary = Record<string, ConfigSummary | Delta>;

export interface BenchmarkRun {
  eval_id: number;
  eval_name?: string;
  configuration: string;
  run_number: number;
  result: {
    pass_rate: number;
    passed: number;
    failed: number;
    total: number;
    time_seconds: number;
    tokens: number;
    tool_calls: number;
    errors: number;
  };
  expectations: Array<BenchmarkExpectation>;
  notes: Array<string>;
}

export interface BenchmarkMetadata {
  skill_name: string;
  skill_path: string;
  executor_model: string;
  analyzer_model: string;
  timestamp: string;
  evals_run: Array<number>;
  runs_per_configuration: number;
}

export interface Benchmark {
  metadata: BenchmarkMetadata;
  runs: Array<BenchmarkRun>;
  run_summary: RunSummary;
  notes: Array<string>;
}

const PRIMARY_CONFIG = 'with_skill';
const ZERO: Stats = { mean: 0, stddev: 0, min: 0, max: 0 };

interface EvalIdentity {
  id: number;
  name?: string;
}

const objectAt = (value: JsonObject, key: string): JsonObject => {
  const field = value[key];
  return isJsonObject(field) ? field : {};
};
const numberAt = (value: JsonObject, key: string, fallback = 0): number => {
  const field = value[key];
  return typeof field === 'number' ? field : fallback;
};
const stringsAt = (value: JsonObject, key: string): Array<string> => {
  const field = value[key];
  return Array.isArray(field)
    ? field.filter((item): item is string => typeof item === 'string')
    : [];
};
const round4 = (value: number): number => Math.round(value * 10_000) / 10_000;

export function calculateStats(values: ReadonlyArray<number>): Stats {
  if (values.length === 0) {
    return { ...ZERO };
  }
  const n = values.length;
  const mean = values.reduce((sum, value) => sum + value, 0) / n;
  const stddev =
    n > 1
      ? Math.sqrt(
          values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (n - 1),
        )
      : 0;
  return {
    mean: round4(mean),
    stddev: round4(stddev),
    min: round4(Math.min(...values)),
    max: round4(Math.max(...values)),
  };
}

function readObject(file: string): JsonObject {
  const value: unknown = JSON.parse(readFileSync(file, 'utf8'));
  return isJsonObject(value) ? value : {};
}

const isDir = (path: string): boolean =>
  existsSync(path) && statSync(path).isDirectory();

const childDirs = (dir: string, prefix = ''): Array<string> =>
  readdirSync(dir)
    .filter((name) => name.startsWith(prefix) && isDir(join(dir, name)))
    .toSorted();

function evalIdentity(
  evalDir: string,
  dirName: string,
  index: number,
): EvalIdentity {
  const metadataPath = join(evalDir, 'eval_metadata.json');
  if (existsSync(metadataPath)) {
    try {
      const metadata = readObject(metadataPath);
      const identity: EvalIdentity = {
        id: numberAt(metadata, 'eval_id', index),
      };
      if (typeof metadata.eval_name === 'string') {
        identity.name = metadata.eval_name;
      }
      return identity;
    } catch {
      return { id: index };
    }
  }
  const parsed = Number.parseInt(dirName.split('-')[1] ?? '', 10);
  return { id: Number.isNaN(parsed) ? index : parsed };
}

function configOrder(configs: ReadonlyArray<string>): Array<string> {
  return configs.includes(PRIMARY_CONFIG)
    ? [PRIMARY_CONFIG, ...configs.filter((c) => c !== PRIMARY_CONFIG)]
    : [...configs];
}

export function loadRunResults(
  benchmarkDir: string,
  warn: (message: string) => void = (message) =>
    process.stdout.write(`${message}\n`),
): Map<string, Array<RunResult>> {
  const runsDir = join(benchmarkDir, 'runs');
  let searchDir: string;
  if (existsSync(runsDir)) {
    searchDir = runsDir;
  } else if (childDirs(benchmarkDir, 'eval-').length > 0) {
    searchDir = benchmarkDir;
  } else {
    warn(`No eval directories found in ${benchmarkDir} or ${runsDir}`);
    return new Map();
  }
  const results = new Map<string, Array<RunResult>>();
  for (const [evalIndex, evalName] of childDirs(searchDir, 'eval-').entries()) {
    const evalDir = join(searchDir, evalName);
    const identity = evalIdentity(evalDir, evalName, evalIndex);
    for (const config of childDirs(evalDir)) {
      const configDir = join(evalDir, config);
      const runDirs = childDirs(configDir, 'run-');
      if (runDirs.length === 0) {
        continue;
      }
      const list = results.get(config) ?? [];
      results.set(config, list);
      for (const runName of runDirs) {
        const runDir = join(configDir, runName);
        const runNumber = Number.parseInt(runName.split('-')[1] ?? '', 10);
        const gradingFile = join(runDir, 'grading.json');
        if (!existsSync(gradingFile)) {
          warn(`Warning: grading.json not found in ${runDir}`);
          continue;
        }
        let grading: JsonObject;
        try {
          grading = readObject(gradingFile);
        } catch (error) {
          warn(
            `Warning: Invalid JSON in ${gradingFile}: ${error instanceof Error ? error.message : String(error)}`,
          );
          continue;
        }
        const summary = objectAt(grading, 'summary');
        let timeSeconds = numberAt(
          objectAt(grading, 'timing'),
          'total_duration_seconds',
        );
        let tokens = 0;
        const timingFile = join(runDir, 'timing.json');
        if (existsSync(timingFile)) {
          try {
            const timing = readObject(timingFile);
            if (timeSeconds === 0) {
              timeSeconds = numberAt(timing, 'total_duration_seconds');
            }
            tokens = numberAt(timing, 'total_tokens');
          } catch {
            tokens = 0;
          }
        }
        const metrics = objectAt(grading, 'execution_metrics');
        if (!tokens) {
          tokens = numberAt(metrics, 'output_chars');
        }
        const rawExpectations = Array.isArray(grading.expectations)
          ? grading.expectations.filter(isJsonObject)
          : [];
        for (const expectation of rawExpectations) {
          if (!('text' in expectation) || !('passed' in expectation)) {
            warn(
              `Warning: expectation in ${gradingFile} missing required fields (text, passed, evidence): ${JSON.stringify(expectation)}`,
            );
          }
        }
        const notesSummary = objectAt(grading, 'user_notes_summary');
        list.push({
          eval_id: identity.id,
          ...(identity.name !== undefined && { eval_name: identity.name }),
          run_number: runNumber,
          pass_rate: numberAt(summary, 'pass_rate'),
          passed: numberAt(summary, 'passed'),
          failed: numberAt(summary, 'failed'),
          total: numberAt(summary, 'total'),
          time_seconds: timeSeconds,
          tokens,
          tool_calls: numberAt(metrics, 'total_tool_calls'),
          errors: numberAt(metrics, 'errors_encountered'),
          expectations: rawExpectations.map((expectation) => ({
            text: String(expectation.text ?? ''),
            passed: expectation.passed === true,
            ...(typeof expectation.evidence === 'string' && {
              evidence: expectation.evidence,
            }),
          })),
          notes: [
            ...stringsAt(notesSummary, 'uncertainties'),
            ...stringsAt(notesSummary, 'needs_review'),
            ...stringsAt(notesSummary, 'workarounds'),
          ],
        });
      }
    }
  }
  return new Map(
    configOrder([...results.keys()]).map((config) => [
      config,
      results.get(config) ?? [],
    ]),
  );
}

const signed = (value: number, digits: number): string =>
  `${value >= 0 ? '+' : '-'}${Math.abs(value).toFixed(digits)}`;

export function aggregateResults(
  results: ReadonlyMap<string, ReadonlyArray<RunResult>>,
): RunSummary {
  const summaries = new Map<string, ConfigSummary>();
  const configs = [...results.keys()];
  for (const config of configs) {
    const runs = results.get(config) ?? [];
    summaries.set(
      config,
      runs.length === 0
        ? {
            pass_rate: { ...ZERO },
            time_seconds: { ...ZERO },
            tokens: { ...ZERO },
          }
        : {
            pass_rate: calculateStats(runs.map((r) => r.pass_rate)),
            time_seconds: calculateStats(runs.map((r) => r.time_seconds)),
            tokens: calculateStats(runs.map((r) => r.tokens)),
          },
    );
  }
  const primary =
    configs[0] === undefined ? undefined : summaries.get(configs[0]);
  const baseline =
    configs[1] === undefined ? undefined : summaries.get(configs[1]);
  const mean = (
    summary: ConfigSummary | undefined,
    key: keyof ConfigSummary,
  ): number => summary?.[key].mean ?? 0;
  const runSummary: RunSummary = Object.fromEntries(summaries);
  runSummary.delta = {
    pass_rate: signed(
      mean(primary, 'pass_rate') - mean(baseline, 'pass_rate'),
      2,
    ),
    time_seconds: signed(
      mean(primary, 'time_seconds') - mean(baseline, 'time_seconds'),
      1,
    ),
    tokens: signed(mean(primary, 'tokens') - mean(baseline, 'tokens'), 0),
  };
  return runSummary;
}

export function generateBenchmark(
  benchmarkDir: string,
  skillName = '',
  skillPath = '',
  metadata: Partial<BenchmarkMetadata> = {},
  warn?: (message: string) => void,
): Benchmark {
  const results = loadRunResults(benchmarkDir, warn);
  const runSummary = aggregateResults(results);
  const runs: Array<BenchmarkRun> = [];
  for (const [config, list] of results) {
    for (const result of list) {
      runs.push({
        eval_id: result.eval_id,
        ...(result.eval_name !== undefined && { eval_name: result.eval_name }),
        configuration: config,
        run_number: result.run_number,
        result: {
          pass_rate: result.pass_rate,
          passed: result.passed,
          failed: result.failed,
          total: result.total,
          time_seconds: result.time_seconds,
          tokens: result.tokens,
          tool_calls: result.tool_calls,
          errors: result.errors,
        },
        expectations: result.expectations,
        notes: result.notes,
      });
    }
  }
  const evalIds = [
    ...new Set([...results.values()].flat().map((r) => r.eval_id)),
  ].toSorted((a, b) => a - b);
  return {
    metadata: {
      skill_name: skillName || '<skill-name>',
      skill_path: skillPath || '<path/to/skill>',
      executor_model: '<model-name>',
      analyzer_model: '<model-name>',
      timestamp: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      evals_run: evalIds,
      runs_per_configuration: 3,
      ...metadata,
    },
    runs,
    run_summary: runSummary,
    notes: [],
  };
}

export function isConfigSummary(
  value: ConfigSummary | Delta | undefined,
): value is ConfigSummary {
  return value !== undefined && typeof value.pass_rate === 'object';
}

const titleCase = (config: string): string =>
  config
    .replaceAll('_', ' ')
    .replaceAll(
      /\w\S*/g,
      (word) => word[0].toUpperCase() + word.slice(1).toLowerCase(),
    );

const stat = (s: ConfigSummary | undefined, key: keyof ConfigSummary): Stats =>
  s?.[key] ?? ZERO;
const percent = (s: ConfigSummary | undefined): string =>
  `${(stat(s, 'pass_rate').mean * 100).toFixed(0)}% ± ${(stat(s, 'pass_rate').stddev * 100).toFixed(0)}%`;
const time = (s: ConfigSummary | undefined): string =>
  `${stat(s, 'time_seconds').mean.toFixed(1)}s ± ${stat(s, 'time_seconds').stddev.toFixed(1)}s`;
const tokens = (s: ConfigSummary | undefined): string =>
  `${stat(s, 'tokens').mean.toFixed(0)} ± ${stat(s, 'tokens').stddev.toFixed(0)}`;

export function generateMarkdown(benchmark: Benchmark): string {
  const { metadata } = benchmark;
  const summary = benchmark.run_summary;
  const configs = Object.keys(summary).filter((key) => key !== 'delta');
  const configA = configs[0] ?? 'config_a';
  const configB = configs[1] ?? 'config_b';
  const a = summary[configA];
  const b = summary[configB];
  const aSummary = isConfigSummary(a) ? a : undefined;
  const bSummary = isConfigSummary(b) ? b : undefined;
  const deltaValue = summary.delta;
  const delta =
    deltaValue && !isConfigSummary(deltaValue) ? deltaValue : undefined;
  const lines = [
    `# Skill Benchmark: ${metadata.skill_name}`,
    '',
    `**Model**: ${metadata.executor_model}`,
    `**Date**: ${metadata.timestamp}`,
    `**Evals**: ${metadata.evals_run.join(', ')} (${metadata.runs_per_configuration} runs each per configuration)`,
    '',
    '## Summary',
    '',
    `| Metric | ${titleCase(configA)} | ${titleCase(configB)} | Delta |`,
    '|--------|------------|---------------|-------|',
    `| Pass Rate | ${percent(aSummary)} | ${percent(bSummary)} | ${delta?.pass_rate ?? '—'} |`,
    `| Time | ${time(aSummary)} | ${time(bSummary)} | ${delta?.time_seconds ?? '—'}s |`,
    `| Tokens | ${tokens(aSummary)} | ${tokens(bSummary)} | ${delta?.tokens ?? '—'} |`,
  ];
  if (benchmark.notes.length > 0) {
    lines.push('', '## Notes', '');
    for (const note of benchmark.notes) {
      lines.push(`- ${note}`);
    }
  }
  return lines.join('\n');
}

export function writeBenchmark(
  benchmark: Benchmark,
  outputJson: string,
): string {
  const outputMd = outputJson.replace(/\.json$/, '') + '.md';
  writeFileSync(outputJson, `${JSON.stringify(benchmark, null, 2)}\n`);
  writeFileSync(outputMd, generateMarkdown(benchmark));
  return outputMd;
}

const out = (line = ''): boolean => process.stdout.write(`${line}\n`);

const USAGE = `usage: aggregate-benchmark.ts <benchmark_dir> [--skill-name NAME] [--skill-path PATH] [-o OUTPUT]

Aggregate benchmark run results into summary statistics.`;

function main(): void {
  const { values, positionals } = parseArgs(USAGE, {
    allowPositionals: true,
    options: {
      'skill-name': { type: 'string', default: '' },
      'skill-path': { type: 'string', default: '' },
      output: { type: 'string', short: 'o' },
    },
  });
  const dirArg = positionals[0];
  if (dirArg === undefined) {
    throw new ScriptError(USAGE, 2);
  }
  const benchmarkDir = userPath(dirArg);
  if (!existsSync(benchmarkDir)) {
    throw new ScriptError(`Directory not found: ${benchmarkDir}`);
  }
  const benchmark = generateBenchmark(
    benchmarkDir,
    values['skill-name'],
    values['skill-path'],
  );
  const outputJson = values.output
    ? userPath(values.output)
    : join(benchmarkDir, 'benchmark.json');
  const outputMd = writeBenchmark(benchmark, outputJson);
  out(`Generated: ${outputJson}`);
  out(`Generated: ${outputMd}`);
  out();
  out('Summary:');
  for (const [config, summary] of Object.entries(benchmark.run_summary)) {
    if (isConfigSummary(summary)) {
      out(
        `  ${titleCase(config)}: ${(summary.pass_rate.mean * 100).toFixed(1)}% pass rate`,
      );
    }
  }
  const delta = benchmark.run_summary.delta;
  out(
    `  Delta:         ${delta && !isConfigSummary(delta) ? delta.pass_rate : '—'}`,
  );
}

if (process.argv[1] === import.meta.filename) {
  runMain(main);
}
