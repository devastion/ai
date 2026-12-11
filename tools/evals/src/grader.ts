import { existsSync, readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isJsonObject, str } from '@devastion/harness';
import type { JsonObject } from '@devastion/harness';
import {
  METRICS_FILE,
  OUTPUTS_DIRNAME,
  TIMING_FILE,
  TRANSCRIPT_FILE,
} from './artifacts.ts';
import { ask } from './ask.ts';
import type { CheckResult } from './checks.ts';
import { judgeSettings } from './settings.ts';
import type { Transcript } from './transcript.ts';

export interface Expectation {
  text: string;
  passed: boolean;
  evidence: string;
}

interface GradingSummary {
  passed: number;
  failed: number;
  total: number;
  pass_rate: number;
}

export interface Grading {
  expectations: Array<Expectation>;
  summary: GradingSummary;
  timing: JsonObject;
  execution_metrics?: JsonObject;
}

const GRADING_FILE = 'grading.json';
const SKILL_CREATOR_DIR = join(import.meta.dirname, '..', 'skill-creator');
export const JUDGE_TOOLS = ['read', 'write', 'ls', 'grep', 'find'];
const TIMING_KEYS = [
  'executor_duration_seconds',
  'grader_duration_seconds',
  'total_duration_seconds',
] as const;
const NO_USAGE: Transcript['usage'] = {
  input: 0,
  output: 0,
  totalTokens: 0,
  cost: 0,
};

export function readAgentInstructions(name: string): string {
  return readFileSync(join(SKILL_CREATOR_DIR, 'agents', `${name}.md`), 'utf8');
}

function graderPrompt(
  runDir: string,
  expectations: ReadonlyArray<string>,
): string {
  const outputs = join(runDir, OUTPUTS_DIRNAME);
  return [
    readAgentInstructions('grader'),
    '',
    '---',
    '',
    '## Your inputs',
    '',
    '- **expectations**:',
    ...expectations.map((text, index) => `  ${index + 1}. ${text}`),
    `- **transcript_path**: ${join(runDir, TRANSCRIPT_FILE)}`,
    `- **outputs_dir**: ${outputs}`,
    '',
    'The executor was a coding agent working in a copy of a project. In outputs_dir:',
    '',
    '- `final_answer.md`: its final answer to the user',
    '- `workspace_changes.txt`: its commits, every change it made to the project since the run started, and `git status`',
    '- `workspace/`: the project as it was left after the run',
    `- \`${METRICS_FILE}\`: executor metrics`,
    '',
    `Your tools are ${JUDGE_TOOLS.join(', ')}; you cannot run commands. Write the result to ${join(runDir, GRADING_FILE)}, keep the expectations in the order given, and use their text unchanged.`,
  ].join('\n');
}

export function readJsonObject(file: string): JsonObject | undefined {
  if (!existsSync(file)) {
    return undefined;
  }
  try {
    const value: unknown = JSON.parse(readFileSync(file, 'utf8'));
    return isJsonObject(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

export function objectInText(text: string): JsonObject | undefined {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) {
    return undefined;
  }
  try {
    const value: unknown = JSON.parse(text.slice(start, end + 1));
    return isJsonObject(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

function summarise(expectations: ReadonlyArray<Expectation>): GradingSummary {
  const passed = expectations.filter((e) => e.passed).length;
  const total = expectations.length;
  return {
    passed,
    failed: total - passed,
    total,
    pass_rate: total === 0 ? 0 : Math.round((passed / total) * 10_000) / 10_000,
  };
}

function verdicts(
  expectations: ReadonlyArray<string>,
  graded: JsonObject | undefined,
  failure: string,
): Array<Expectation> {
  const list =
    graded && Array.isArray(graded.expectations)
      ? graded.expectations
      : undefined;
  return expectations.map((text, index) => {
    const verdict = list?.[index];
    if (!isJsonObject(verdict) || typeof verdict.passed !== 'boolean') {
      return {
        text,
        passed: false,
        evidence: list
          ? 'the grader gave no verdict for this expectation'
          : failure,
      };
    }
    return {
      text,
      passed: verdict.passed,
      evidence: str(verdict.evidence) ?? '',
    };
  });
}

export async function gradeRun(options: {
  runDir: string;
  expectations: ReadonlyArray<string>;
  checks: ReadonlyArray<CheckResult>;
}): Promise<{
  grading: Grading;
  assertions: Array<Expectation>;
  usage: Transcript['usage'];
}> {
  const { runDir, expectations } = options;
  const gradingFile = join(runDir, GRADING_FILE);
  const timingFile = join(runDir, TIMING_FILE);
  let graded: JsonObject | undefined;
  let usage = NO_USAGE;
  let failure = '';
  const timing: JsonObject = { ...readJsonObject(timingFile) };
  if (expectations.length > 0) {
    const start = new Date();
    const answer = await ask(
      graderPrompt(runDir, expectations),
      judgeSettings(),
      { cwd: runDir, tools: JUDGE_TOOLS },
    );
    const end = new Date();
    usage = answer.usage;
    graded = readJsonObject(gradingFile) ?? objectInText(answer.text);
    failure = `the grader wrote no valid ${GRADING_FILE} (exit ${answer.code}): ${answer.stderr.slice(-300) || answer.text.slice(0, 300)}`;
    timing.grader_start = start.toISOString();
    timing.grader_end = end.toISOString();
    timing.grader_duration_seconds =
      Math.round((end.getTime() - start.getTime()) / 100) / 10;
    await writeFile(timingFile, `${JSON.stringify(timing, null, 2)}\n`);
  }
  const assertions = verdicts(expectations, graded, failure);
  const all: Array<Expectation> = [
    ...options.checks.map((check) => ({
      text: check.name,
      passed: check.pass,
      evidence: check.detail ?? '',
    })),
    ...assertions,
  ];
  const metrics = readJsonObject(join(runDir, OUTPUTS_DIRNAME, METRICS_FILE));
  const gradingTiming: JsonObject = isJsonObject(graded?.timing)
    ? { ...graded.timing }
    : {};
  for (const key of TIMING_KEYS) {
    const value = timing[key];
    if (typeof value === 'number') {
      gradingTiming[key] = value;
    }
  }
  const grading: Grading = {
    ...graded,
    expectations: all,
    summary: summarise(all),
    timing: gradingTiming,
  };
  if (graded?.execution_metrics === undefined && metrics) {
    grading.execution_metrics = metrics;
  }
  await writeFile(gradingFile, `${JSON.stringify(grading, null, 2)}\n`);
  return { grading, assertions, usage };
}
