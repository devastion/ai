import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import {
  findRuns,
  generateHtml,
  loadPreviousIteration,
} from '../skill-creator/eval-viewer/generate-review.ts';
import { renderEvalReview } from '../skill-creator/scripts/review-eval-set.ts';
import { renderTranscript } from '../src/artifacts.ts';
import { gradeRun } from '../src/grader.ts';
import {
  appendHistory,
  benchmarkHistory,
  triggerHistory,
} from '../src/history.ts';
import type { HistoryEntry } from '../src/history.ts';

const dirs: Array<string> = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'review-test-'));
  dirs.push(dir);
  return dir;
}

function write(path: string, content: string | Buffer): void {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, content);
}

function workspace(): string {
  const dir = tempDir();
  for (const [id, config] of [
    [2, 'with_skill'],
    [1, 'without_skill'],
  ] as const) {
    const run = join(dir, `eval-${id}`, config, 'run-1');
    write(
      join(dir, `eval-${id}`, 'eval_metadata.json'),
      JSON.stringify({ eval_id: id, prompt: `prompt ${id}` }),
    );
    write(
      join(run, 'transcript.md'),
      `## Eval Prompt\n\nfrom transcript ${id}\n`,
    );
    write(join(run, 'outputs', 'final_answer.md'), `answer ${id}`);
    write(join(run, 'outputs', 'metrics.json'), '{}');
    write(join(run, 'outputs', 'chart.png'), Buffer.from([1, 2, 3]));
    write(join(run, 'outputs', 'workspace', 'nested.txt'), 'nested');
    write(
      join(run, 'grading.json'),
      JSON.stringify({ summary: { passed: 1 } }),
    );
  }
  return dir;
}

describe('findRuns', () => {
  it('finds each directory with outputs/ and embeds its files', () => {
    const runs = findRuns(workspace());
    expect(runs.map((run) => run.id)).toEqual([
      'eval-1-without_skill-run-1',
      'eval-2-with_skill-run-1',
    ]);
    const [first] = runs;
    expect(first?.prompt).toBe('from transcript 1');
    expect(first?.outputs).toEqual([
      {
        name: 'chart.png',
        type: 'image',
        mime: 'image/png',
        data_uri: 'data:image/png;base64,AQID',
      },
      { name: 'final_answer.md', type: 'text', content: 'answer 1' },
    ]);
    expect(first?.grading).toEqual({ summary: { passed: 1 } });
  });
});

describe('loadPreviousIteration', () => {
  it('keeps non-empty feedback and the outputs of each run', () => {
    const dir = workspace();
    write(
      join(dir, 'feedback.json'),
      JSON.stringify({
        reviews: [
          { run_id: 'eval-1-without_skill-run-1', feedback: 'too long' },
          { run_id: 'eval-2-with_skill-run-1', feedback: '  ' },
          { run_id: 'gone', feedback: 'old run' },
        ],
      }),
    );
    const previous = loadPreviousIteration(dir);
    expect(previous.get('eval-1-without_skill-run-1')?.feedback).toBe(
      'too long',
    );
    expect(previous.get('eval-2-with_skill-run-1')?.feedback).toBe('');
    expect(previous.get('gone')).toEqual({ feedback: 'old run', outputs: [] });
  });
});

describe('generateHtml (viewer)', () => {
  it('embeds the data where the template asks for it', () => {
    const html = generateHtml(findRuns(workspace()), 'plan', undefined, {
      notes: ['</script>'],
    });
    const match = /const EMBEDDED_DATA = (\{.*\});/.exec(html);
    expect(html).not.toContain('/*__EMBEDDED_DATA__*/');
    const data: unknown = JSON.parse(match?.[1] ?? '');
    expect(data).toMatchObject({
      skill_name: 'plan',
      previous_feedback: {},
      benchmark: { notes: ['</script>'] },
    });
    expect(match?.[1]).not.toContain('</script>');
  });
});

describe('renderEvalReview', () => {
  it('fills the placeholders of the eval set review page', () => {
    const html = renderEvalReview(
      [{ query: 'a <b>', should_trigger: true }],
      'pdf',
      'Fill & sign.',
    );
    expect(html).not.toContain('PLACEHOLDER');
    expect(html).toContain(
      'const EVAL_DATA = [{"query":"a <b>","should_trigger":true}];',
    );
    expect(html).toContain('Fill &amp; sign.');
  });
});

describe('gradeRun', () => {
  it('writes the checks as expectations when there is nothing to judge', async () => {
    const runDir = tempDir();
    write(
      join(runDir, 'timing.json'),
      JSON.stringify({
        total_duration_seconds: 4.2,
        executor_duration_seconds: 4.2,
      }),
    );
    write(
      join(runDir, 'outputs', 'metrics.json'),
      JSON.stringify({ total_tool_calls: 2 }),
    );
    const { grading, assertions } = await gradeRun({
      runDir,
      expectations: [],
      checks: [
        { name: 'file exists', pass: true, detail: 'yes' },
        { name: 'tests pass', pass: false },
      ],
    });
    expect(assertions).toEqual([]);
    expect(grading).toEqual({
      expectations: [
        { text: 'file exists', passed: true, evidence: 'yes' },
        { text: 'tests pass', passed: false, evidence: '' },
      ],
      summary: { passed: 1, failed: 1, total: 2, pass_rate: 0.5 },
      timing: { executor_duration_seconds: 4.2, total_duration_seconds: 4.2 },
      execution_metrics: { total_tool_calls: 2 },
    });
    const written: unknown = JSON.parse(
      readFileSync(join(runDir, 'grading.json'), 'utf8'),
    );
    expect(written).toEqual(grading);
  });
});

describe('renderTranscript', () => {
  it('starts with the prompt the viewer falls back to', () => {
    const text = renderTranscript(
      'Do it.',
      {
        toolCalls: [
          {
            id: '1',
            name: 'read',
            args: { path: 'a' },
            resultText: 'x',
            isError: true,
          },
        ],
        finalText: 'Done.',
        turns: 2,
        usage: { input: 0, output: 0, totalTokens: 0, cost: 0 },
      },
      '',
    );
    expect(text).toContain('## Eval Prompt\n\nDo it.\n');
    expect(text).toContain('### Step 1: read (error)');
    expect(text).toContain('## Final Answer\n\nDone.');
  });
});

const entry = (
  date: string,
  model: string,
  kind: 'benchmark' | 'triggers',
): HistoryEntry => ({
  date,
  sha: 'abc',
  dirty: false,
  agent: 'agent',
  provider: 'p',
  model,
  skillHash: 's',
  evalsHash: 'e',
  ...(kind === 'benchmark'
    ? {
        benchmark: {
          iteration: 'iteration-1',
          baseline: 'without_skill',
          runs_per_configuration: 1,
          configurations: {},
          evals: {},
        },
      }
    : {
        triggers: {
          train: { passed: 1, total: 1 },
          validation: { passed: 0, total: 1 },
        },
      }),
});

describe('history', () => {
  it('keeps the last five entries per kind, provider and model', async () => {
    const dir = tempDir();
    for (let day = 10; day < 17; day += 1) {
      await appendHistory(
        'plan',
        entry(`2026-01-${day}`, 'm', 'benchmark'),
        dir,
      );
    }
    await appendHistory('plan', entry('2026-01-01', 'm', 'triggers'), dir);
    const history = await appendHistory(
      'plan',
      entry('2026-01-20', 'other', 'benchmark'),
      dir,
    );
    expect(
      history.entries.map((e) => `${e.model}:${e.date.slice(-2)}`),
    ).toEqual(['m:01', 'm:12', 'm:13', 'm:14', 'm:15', 'm:16', 'other:20']);
  });

  it('summarises a benchmark per configuration and eval', () => {
    const stats = { mean: 0.5, stddev: 0, min: 0.5, max: 0.5 };
    const summary = { pass_rate: stats, time_seconds: stats, tokens: stats };
    const history = benchmarkHistory(
      {
        metadata: {
          skill_name: 'plan',
          skill_path: '',
          executor_model: '',
          analyzer_model: '',
          timestamp: '',
          evals_run: [1],
          runs_per_configuration: 2,
        },
        runs: [1, 0].map((passRate, index) => ({
          eval_id: 1,
          configuration: 'with_skill',
          run_number: index + 1,
          result: {
            pass_rate: passRate,
            passed: 0,
            failed: 0,
            total: 0,
            time_seconds: 0,
            tokens: 0,
            tool_calls: 0,
            errors: 0,
          },
          expectations: [],
          notes: [],
        })),
        run_summary: {
          with_skill: summary,
          delta: { pass_rate: '+0', time_seconds: '+0', tokens: '+0' },
        },
        notes: [],
      },
      {
        iteration: 'iteration-3',
        baseline: 'without_skill',
        costs: { with_skill: 0.25 },
      },
    );
    expect(history).toEqual({
      iteration: 'iteration-3',
      baseline: 'without_skill',
      runs_per_configuration: 2,
      configurations: { with_skill: { ...summary, cost: 0.25 } },
      evals: { '1': { with_skill: 0.5 } },
    });
  });

  it('scores trigger queries per split', () => {
    const results = [
      {
        query: 'a',
        should_trigger: true,
        trigger_rate: 1,
        triggers: 1,
        runs: 1,
        pass: true,
      },
      {
        query: 'b',
        should_trigger: false,
        trigger_rate: 1,
        triggers: 1,
        runs: 1,
        pass: false,
      },
    ];
    expect(
      triggerHistory(
        [
          { query: 'a', should_trigger: true, split: 'train' },
          { query: 'b', should_trigger: false, split: 'validation' },
        ],
        {
          skill_name: 'x',
          description: '',
          results,
          summary: { total: 2, passed: 1, failed: 1 },
        },
      ),
    ).toEqual({
      train: { passed: 1, total: 1 },
      validation: { passed: 0, total: 1 },
    });
  });
});
