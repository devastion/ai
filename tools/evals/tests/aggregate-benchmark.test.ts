import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import {
  aggregateResults,
  calculateStats,
  generateBenchmark,
  generateMarkdown,
  loadRunResults,
} from '../skill-creator/scripts/aggregate-benchmark.ts';

const dirs: Array<string> = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function writeJson(path: string, value: unknown): void {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, JSON.stringify(value));
}

function grading(passed: number, total: number, seconds: number) {
  return {
    expectations: Array.from({ length: total }, (_, i) => ({
      text: `expectation ${i}`,
      passed: i < passed,
      evidence: 'quoted',
    })),
    summary: {
      passed,
      failed: total - passed,
      total,
      pass_rate: passed / total,
    },
    timing: { total_duration_seconds: seconds },
    execution_metrics: { total_tool_calls: 3, errors_encountered: 1 },
    user_notes_summary: {
      uncertainties: ['unsure'],
      workarounds: ['fell back'],
    },
  };
}

function iteration(): string {
  const dir = mkdtempSync(join(tmpdir(), 'aggregate-test-'));
  dirs.push(dir);
  const run = (config: string, n: number, passed: number, seconds: number) => {
    const runDir = join(dir, 'eval-7', config, `run-${n}`);
    writeJson(join(runDir, 'grading.json'), grading(passed, 2, seconds));
    writeJson(join(runDir, 'timing.json'), {
      total_tokens: 1000 * passed + n,
      total_duration_seconds: seconds,
    });
  };
  writeJson(join(dir, 'eval-7', 'eval_metadata.json'), {
    eval_id: 7,
    eval_name: 'eval-7',
  });
  run('with_skill', 1, 2, 10);
  run('with_skill', 2, 1, 20);
  run('without_skill', 1, 0, 5);
  run('without_skill', 2, 1, 5);
  return dir;
}

describe('calculateStats', () => {
  it('uses the sample standard deviation and rounds to four places', () => {
    expect(calculateStats([1, 2, 3, 4])).toEqual({
      mean: 2.5,
      stddev: 1.291,
      min: 1,
      max: 4,
    });
  });

  it('gives zeros for no values and no spread for one', () => {
    expect(calculateStats([])).toEqual({ mean: 0, stddev: 0, min: 0, max: 0 });
    expect(calculateStats([0.5]).stddev).toBe(0);
  });
});

describe('loadRunResults', () => {
  it('reads every run of every configuration, with_skill first', () => {
    const results = loadRunResults(iteration(), () => {});
    expect([...results.keys()]).toEqual(['with_skill', 'without_skill']);
    const first = results.get('with_skill')?.[0];
    expect(first).toMatchObject({
      eval_id: 7,
      eval_name: 'eval-7',
      run_number: 1,
      pass_rate: 1,
      time_seconds: 10,
      tokens: 2001,
      tool_calls: 3,
      errors: 1,
      notes: ['unsure', 'fell back'],
    });
  });

  it('puts with_skill before old_skill', () => {
    const dir = mkdtempSync(join(tmpdir(), 'aggregate-test-'));
    dirs.push(dir);
    for (const config of ['old_skill', 'with_skill']) {
      writeJson(
        join(dir, 'eval-1', config, 'run-1', 'grading.json'),
        grading(1, 1, 1),
      );
    }
    expect([...loadRunResults(dir, () => {}).keys()]).toEqual([
      'with_skill',
      'old_skill',
    ]);
  });

  it('warns about a run without grading.json', () => {
    const dir = mkdtempSync(join(tmpdir(), 'aggregate-test-'));
    dirs.push(dir);
    mkdirSync(join(dir, 'eval-1', 'with_skill', 'run-1'), { recursive: true });
    const warnings: Array<string> = [];
    loadRunResults(dir, (message) => warnings.push(message));
    expect(warnings).toEqual([
      expect.stringContaining('grading.json not found'),
    ]);
  });
});

describe('aggregateResults', () => {
  it('summarises each configuration and the delta of the first two', () => {
    const summary = aggregateResults(loadRunResults(iteration(), () => {}));
    expect(summary.with_skill).toMatchObject({
      pass_rate: { mean: 0.75 },
      time_seconds: { mean: 15 },
    });
    expect(summary.delta).toEqual({
      pass_rate: '+0.50',
      time_seconds: '+10.0',
      tokens: '+1000',
    });
  });
});

describe('generateBenchmark', () => {
  it('builds the benchmark.json shape the viewer reads', () => {
    const benchmark = generateBenchmark(
      iteration(),
      'plan',
      'skills/plan',
      {
        runs_per_configuration: 2,
      },
      () => {},
    );
    expect(benchmark.metadata).toMatchObject({
      skill_name: 'plan',
      skill_path: 'skills/plan',
      evals_run: [7],
      runs_per_configuration: 2,
    });
    expect(benchmark.runs).toHaveLength(4);
    expect(benchmark.runs[0]).toMatchObject({
      eval_id: 7,
      configuration: 'with_skill',
      run_number: 1,
      result: { pass_rate: 1, passed: 2, total: 2 },
    });
    expect(generateMarkdown(benchmark)).toContain(
      '| Pass Rate | 75% ± 35% | 25% ± 35% | +0.50 |',
    );
  });
});
