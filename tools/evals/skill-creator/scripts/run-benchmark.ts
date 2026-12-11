#!/usr/bin/env node
import { spawn } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';
import { resolveAgent, ROOT } from '@devastion/harness';
import type { AgentInfo } from '@devastion/harness';
import {
  parseArgs,
  runMain,
  ScriptError,
} from '../../../../apps/agents/scripts/cli.ts';
import { agentWithSkill, removeAgentCopies } from '../../src/agent-copy.ts';
import { ask } from '../../src/ask.ts';
import {
  gradeRun,
  JUDGE_TOOLS,
  readAgentInstructions,
} from '../../src/grader.ts';
import { appendBenchmarkHistory, benchmarkHistory } from '../../src/history.ts';
import { pool } from '../../src/pool.ts';
import { EVAL_DIR, executeRun } from '../../src/run.ts';
import { initRepo } from '../../src/setup.ts';
import { judgeSettings, settings } from '../../src/settings.ts';
import {
  EVALS_DIRNAME,
  FILES_DIRNAME,
  loadSkillEvals,
  resolveFixture,
  toCheck,
} from '../../src/skill-cases.ts';
import type { SkillCase, SkillEvals } from '../../src/skill-cases.ts';
import {
  generateBenchmark,
  isConfigSummary,
  writeBenchmark,
} from './aggregate-benchmark.ts';
import type { Benchmark } from './aggregate-benchmark.ts';

const WITH_SKILL = 'with_skill';
const BASELINES = ['without_skill', 'old_skill'] as const;
const SNAPSHOT_DIRNAME = 'skill-snapshot';
const ANALYZER_SECTION = '# Analyzing Benchmark Results';
const NOTES_FILE = 'benchmark_notes.json';
const ERRORED_FILE = 'errored.json';

interface JobResult {
  cost: number;
  errored: boolean;
}

export function workspaceOf(skill: string): string {
  return join(EVAL_DIR, `${skill}-workspace`);
}

export function nextIteration(workspace: string): number {
  if (!existsSync(workspace)) {
    return 1;
  }
  const numbers = readdirSync(workspace)
    .map((name) => /^iteration-(\d+)$/.exec(name)?.[1])
    .filter((n): n is string => n !== undefined)
    .map(Number);
  return numbers.length === 0 ? 1 : Math.max(...numbers) + 1;
}

export function evalDirName(skillCase: SkillCase): string {
  return `eval-${skillCase.id}`;
}

function caseChecks(skillCase: SkillCase, skill: string, config: string) {
  return skillCase.checks
    .filter(
      (spec) =>
        config !== 'without_skill' ||
        spec.type !== 'skillRead' ||
        spec.skill !== skill,
    )
    .map((spec) => toCheck(spec));
}

interface Job {
  skillCase: SkillCase;
  config: string;
  agent: AgentInfo;
  run: number;
}

async function runJob(
  item: SkillEvals,
  job: Job,
  iterationDir: string,
): Promise<JobResult> {
  const { skillCase, config, run } = job;
  const runDir = join(
    iterationDir,
    evalDirName(skillCase),
    config,
    `run-${run}`,
  );
  const fixtureDir = skillCase.fixture
    ? resolveFixture(item.dir, skillCase.fixture)
    : undefined;
  const outcome = await executeRun(
    {
      name: `${item.skill}-${skillCase.id}`,
      agent: job.agent,
      prompt: skillCase.prompt,
      ...(fixtureDir && { fixtureDir }),
      files: skillCase.files.map((file) => ({
        from: join(item.dir, EVALS_DIRNAME, FILES_DIRNAME, file),
        to: file,
      })),
      setup: [...(skillCase.git ? initRepo() : []), ...skillCase.setup],
      checks: caseChecks(skillCase, item.skill, config),
    },
    runDir,
  );
  writeFileSync(
    join(runDir, 'eval_metadata.json'),
    `${JSON.stringify(metadataOf(item, skillCase), null, 2)}\n`,
  );
  const cost = outcome.transcript.usage.cost;
  if (outcome.errored) {
    const reason = outcome.checks
      .filter((check) => !check.pass)
      .map((check) => `${check.name}: ${check.detail ?? ''}`)
      .at(-1);
    return markErrored(job, runDir, reason ?? 'the run errored', cost);
  }
  const graded = await gradeRun({
    runDir,
    expectations: skillCase.assertions,
    checks: outcome.checks,
  });
  const { summary } = graded.grading;
  process.stderr.write(
    `  ${evalDirName(skillCase)} ${config} run-${run}: ${summary.passed}/${summary.total} expectations, ${(outcome.durationMs / 1000).toFixed(1)}s\n`,
  );
  return { cost: cost + graded.usage.cost, errored: false };
}

function warnUnlessErrored(message: string): void {
  const dir = /grading\.json not found in (.+)$/.exec(message)?.[1];
  if (dir === undefined || !existsSync(join(dir, ERRORED_FILE))) {
    process.stderr.write(`${message}\n`);
  }
}

function markErrored(
  job: Job,
  runDir: string,
  reason: string,
  cost: number,
): JobResult {
  mkdirSync(runDir, { recursive: true });
  writeFileSync(
    join(runDir, ERRORED_FILE),
    `${JSON.stringify({ reason }, null, 2)}\n`,
  );
  process.stderr.write(
    `  ${evalDirName(job.skillCase)} ${job.config} run-${job.run}: errored, left out of the benchmark: ${reason}\n`,
  );
  return { cost, errored: true };
}

function recordFailure(
  job: Job,
  iterationDir: string,
  error: unknown,
): JobResult {
  const runDir = join(
    iterationDir,
    evalDirName(job.skillCase),
    job.config,
    `run-${job.run}`,
  );
  return markErrored(
    job,
    runDir,
    error instanceof Error ? error.message : String(error),
    0,
  );
}

function metadataOf(item: SkillEvals, skillCase: SkillCase) {
  return {
    eval_id: skillCase.id,
    eval_name: evalDirName(skillCase),
    prompt: skillCase.prompt,
    expected_output: skillCase.expectedOutput,
    assertions: skillCase.assertions,
    checks: caseChecks(skillCase, item.skill, WITH_SKILL).map((c) => c.name),
  };
}

function parseNotes(text: string): Array<string> | undefined {
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start === -1 || end <= start) {
    return undefined;
  }
  try {
    const value: unknown = JSON.parse(text.slice(start, end + 1));
    return Array.isArray(value)
      ? value.filter((note): note is string => typeof note === 'string')
      : undefined;
  } catch {
    return undefined;
  }
}

async function analyze(
  benchmarkFile: string,
  skillPath: string,
): Promise<Array<string>> {
  const instructions = readAgentInstructions('analyzer');
  const section = instructions.slice(
    Math.max(0, instructions.indexOf(ANALYZER_SECTION)),
  );
  const outputPath = join(benchmarkFile, '..', NOTES_FILE);
  const prompt = [
    section,
    '',
    '---',
    '',
    '## Your inputs',
    '',
    `- **benchmark_data_path**: ${benchmarkFile}`,
    `- **skill_path**: ${skillPath}`,
    `- **output_path**: ${outputPath}`,
    '',
    `Your tools are ${JUDGE_TOOLS.join(', ')}; you cannot run commands. Each run directory under eval-*/<configuration>/run-*/ holds transcript.md, grading.json and outputs/.`,
  ].join('\n');
  const answer = await ask(prompt, judgeSettings(), {
    cwd: join(benchmarkFile, '..'),
    tools: JUDGE_TOOLS,
  });
  const notes =
    (existsSync(outputPath)
      ? parseNotes(readFileSync(outputPath, 'utf8'))
      : undefined) ?? parseNotes(answer.text);
  if (notes === undefined) {
    process.stderr.write(
      `Warning: the analyzer wrote no notes (exit ${answer.code}): ${answer.stderr.slice(-300)}\n`,
    );
  }
  return notes ?? [];
}

const out = (line = ''): boolean => process.stdout.write(`${line}\n`);

function printSummary(benchmark: Benchmark): void {
  for (const [config, summary] of Object.entries(benchmark.run_summary)) {
    if (isConfigSummary(summary)) {
      out(
        `  ${config}: pass rate ${(summary.pass_rate.mean * 100).toFixed(1)}% ± ${(summary.pass_rate.stddev * 100).toFixed(1)}%, ${summary.time_seconds.mean.toFixed(1)}s, ${summary.tokens.mean.toFixed(0)} tokens`,
      );
    }
  }
  const delta = benchmark.run_summary.delta;
  if (delta && !isConfigSummary(delta)) {
    out(
      `  delta: pass rate ${delta.pass_rate}, time ${delta.time_seconds}s, tokens ${delta.tokens}`,
    );
  }
}

const USAGE = `usage: run-benchmark.ts --skill NAME [--baseline without_skill|old_skill]
                         [--runs N] [--iteration N] [--evals ID,ID]
                         [--concurrency N] [--no-analyze] [--no-history] [--review]
       run-benchmark.ts --skill NAME --snapshot

Run every case in skills/<NAME>/evals/evals.json with the skill and as a
baseline through the built agent, grade each run with agents/grader.md, then
aggregate benchmark.json and benchmark.md and add the analyst's notes. Results go
to tools/evals/.eval/<NAME>-workspace/iteration-<N>/.

--snapshot copies skills/<NAME> to <workspace>/skill-snapshot, the old_skill
baseline; take it before editing the skill.`;

async function main(): Promise<void> {
  const { values } = parseArgs(USAGE, {
    options: {
      skill: { type: 'string' },
      baseline: { type: 'string', default: 'without_skill' },
      runs: { type: 'string', default: process.env.EVAL_RUNS ?? '1' },
      iteration: { type: 'string' },
      evals: { type: 'string' },
      concurrency: {
        type: 'string',
        default: process.env.EVAL_CONCURRENCY ?? '4',
      },
      snapshot: { type: 'boolean', default: false },
      'no-analyze': { type: 'boolean', default: false },
      'no-history': { type: 'boolean', default: false },
      review: { type: 'boolean', default: false },
    },
  });
  const skill = values.skill;
  if (!skill) {
    throw new ScriptError(USAGE, 2);
  }
  const skillPath = join(ROOT, 'skills', skill);
  if (!existsSync(join(skillPath, 'SKILL.md'))) {
    throw new ScriptError(`No SKILL.md found at ${skillPath}`);
  }
  const workspace = workspaceOf(skill);
  const snapshotDir = join(workspace, SNAPSHOT_DIRNAME);
  if (values.snapshot) {
    rmSync(snapshotDir, { recursive: true, force: true });
    cpSync(skillPath, snapshotDir, {
      recursive: true,
      filter: (path) =>
        relative(skillPath, path).split(sep)[0] !== EVALS_DIRNAME,
    });
    process.stdout.write(`Snapshot written to ${snapshotDir}\n`);
    return;
  }
  const baseline = BASELINES.find((name) => name === values.baseline);
  if (!baseline) {
    throw new ScriptError(
      `--baseline must be one of ${BASELINES.join(', ')}`,
      2,
    );
  }
  if (baseline === 'old_skill' && !existsSync(join(snapshotDir, 'SKILL.md'))) {
    throw new ScriptError(
      `no snapshot at ${snapshotDir}: run with --snapshot before editing the skill`,
    );
  }
  const item = loadSkillEvals(join(ROOT, 'skills')).find(
    (s) => s.skill === skill,
  );
  const selected = new Set(
    (values.evals ?? '')
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean),
  );
  const cases = (item?.cases ?? []).filter(
    (c) => selected.size === 0 || selected.has(String(c.id)),
  );
  if (!item || cases.length === 0) {
    throw new ScriptError(
      `skills/${skill}/evals/evals.json has no matching cases`,
    );
  }
  const runs = Math.max(1, Number(values.runs) || 1);
  const iteration = values.iteration
    ? Number(values.iteration)
    : nextIteration(workspace);
  const iterationDir = join(workspace, `iteration-${iteration}`);
  if (existsSync(iterationDir)) {
    throw new ScriptError(
      `${iterationDir} exists already: pick another --iteration`,
    );
  }
  const s = settings();
  const agent = resolveAgent(s.agent);
  const configurations = [
    { config: WITH_SKILL, agent: agentWithSkill(agent, skill, skillPath) },
    {
      config: baseline,
      agent:
        baseline === 'old_skill'
          ? agentWithSkill(agent, skill, snapshotDir)
          : agentWithSkill(agent, skill),
    },
  ];
  for (const skillCase of cases) {
    const evalDir = join(iterationDir, evalDirName(skillCase));
    mkdirSync(evalDir, { recursive: true });
    writeFileSync(
      join(evalDir, 'eval_metadata.json'),
      `${JSON.stringify(metadataOf(item, skillCase), null, 2)}\n`,
    );
  }
  const jobs: Array<Job> = cases.flatMap((skillCase) =>
    configurations.flatMap(({ config, agent: configAgent }) =>
      Array.from({ length: runs }, (_, index) => ({
        skillCase,
        config,
        agent: configAgent,
        run: index + 1,
      })),
    ),
  );
  process.stderr.write(
    `Running ${jobs.length} runs (${cases.length} cases × ${configurations.length} configurations × ${runs}) into ${relative(process.cwd(), iterationDir)}\n`,
  );
  const costs: Record<string, number> = {};
  const results = await pool(
    jobs,
    Math.max(1, Number(values.concurrency) || 1),
    (job) =>
      runJob(item, job, iterationDir).catch((error: unknown) =>
        recordFailure(job, iterationDir, error),
      ),
  );
  for (const [index, job] of jobs.entries()) {
    costs[job.config] =
      (costs[job.config] ?? 0) + (results[index]?.cost ?? 0) / runs;
  }
  const errored = results.filter((result) => result.errored).length;
  const judge = judgeSettings();
  const benchmark = generateBenchmark(
    iterationDir,
    skill,
    relative(ROOT, skillPath),
    {
      executor_model: `${s.provider}/${s.model}`,
      analyzer_model: `${judge.provider}/${judge.model}`,
      runs_per_configuration: runs,
    },
    warnUnlessErrored,
  );
  const benchmarkFile = join(iterationDir, 'benchmark.json');
  writeBenchmark(benchmark, benchmarkFile);
  if (!values['no-analyze']) {
    benchmark.notes = await analyze(benchmarkFile, skillPath);
    writeBenchmark(benchmark, benchmarkFile);
  }
  if (errored > 0) {
    process.stderr.write(
      `${errored} errored run(s) (no model output, a non-zero exit or a provider error) left out of the benchmark\n`,
    );
  }
  if (!values['no-history'] && benchmark.runs.length > 0) {
    await appendBenchmarkHistory({
      skill,
      skillPath,
      agent: agent.name,
      benchmark: benchmarkHistory(benchmark, {
        iteration: `iteration-${iteration}`,
        baseline,
        costs,
      }),
      errored,
    });
  }
  process.stdout.write(`\nBenchmark: ${benchmarkFile}\n`);
  printSummary(benchmark);
  const previous = join(workspace, `iteration-${iteration - 1}`);
  const reviewArgs = [
    join(import.meta.dirname, '..', 'eval-viewer', 'generate-review.ts'),
    iterationDir,
    '--skill-name',
    skill,
    '--benchmark',
    benchmarkFile,
    ...(existsSync(previous) ? ['--previous-workspace', previous] : []),
  ];
  if (values.review) {
    removeAgentCopies();
    spawn(process.execPath, reviewArgs, { stdio: 'inherit' });
    return;
  }
  process.stdout.write(
    `\nReview the outputs:\n  node ${reviewArgs.map((arg) => (isAbsolute(arg) ? relative(process.cwd(), arg) : arg)).join(' ')}\n`,
  );
}

if (process.argv[1] === import.meta.filename) {
  runMain(main);
}
