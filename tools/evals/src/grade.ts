import { cpSync } from 'node:fs';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  isJsonObject,
  parseJsonLines,
  resolveAgent,
  str,
} from '@devastion/harness';
import { exec } from './proc.ts';
import { judgeSettings } from './settings.ts';
import { readTranscript } from './transcript.ts';
import type { Transcript } from './transcript.ts';

export interface AssertionResult {
  text: string;
  passed: boolean;
  evidence: string;
}

export interface GradeInput {
  finalText: string;
  diff: string;
  toolCalls: Array<{ name: string; isError: boolean }>;
}

const FINAL_TEXT_LIMIT = 8000;
const DIFF_LIMIT = 12_000;
const EVIDENCE_LIMIT = 500;
const NO_USAGE: Transcript['usage'] = {
  input: 0,
  output: 0,
  totalTokens: 0,
  cost: 0,
};

function graderPrompt(
  assertions: ReadonlyArray<string>,
  input: GradeInput,
): string {
  const tools =
    input.toolCalls
      .map((call) => `${call.name}${call.isError ? ' (error)' : ''}`)
      .join(', ') || 'none';
  return [
    'You grade the output of a coding agent against assertions. You cannot run anything; judge only the material below.',
    '',
    'Rules:',
    '- An assertion passes only when you can quote concrete evidence for it from the material. Quote it in "evidence".',
    '- A superficial match is not evidence: the output must show the substance the assertion asks for.',
    '- When the material does not clearly show it, the assertion fails. Unclear means fail.',
    '- Reply with a JSON array only, no prose and no code fence: one object per assertion, in order, each {"text": string, "passed": boolean, "evidence": string}.',
    '',
    '<assertions>',
    ...assertions.map((assertion, index) => `${index + 1}. ${assertion}`),
    '</assertions>',
    '',
    `<tool_calls>${tools}</tool_calls>`,
    '',
    '<final_answer>',
    input.finalText.slice(0, FINAL_TEXT_LIMIT),
    '</final_answer>',
    '',
    '<workspace_diff>',
    input.diff.slice(0, DIFF_LIMIT) || '(no changes)',
    '</workspace_diff>',
  ].join('\n');
}

function failAll(
  assertions: ReadonlyArray<string>,
  evidence: string,
): Array<AssertionResult> {
  return assertions.map((text) => ({ text, passed: false, evidence }));
}

function parseVerdicts(
  assertions: ReadonlyArray<string>,
  reply: string,
): Array<AssertionResult> {
  const start = reply.indexOf('[');
  const end = reply.lastIndexOf(']');
  let verdicts: ReadonlyArray<unknown>;
  try {
    const value: unknown = JSON.parse(reply.slice(start, end + 1));
    if (!Array.isArray(value)) {
      throw new TypeError('the reply is not a JSON array');
    }
    verdicts = value;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return failAll(assertions, `judge reply is not valid JSON: ${message}`);
  }
  return assertions.map((text, index) => {
    const verdict = verdicts[index];
    if (!isJsonObject(verdict) || typeof verdict.passed !== 'boolean') {
      return {
        text,
        passed: false,
        evidence: 'judge reply has no verdict for this assertion',
      };
    }
    return {
      text,
      passed: verdict.passed,
      evidence: (str(verdict.evidence) ?? '').slice(0, EVIDENCE_LIMIT),
    };
  });
}

export async function gradeAssertions(
  assertions: ReadonlyArray<string>,
  input: GradeInput,
): Promise<{ results: Array<AssertionResult>; usage: Transcript['usage'] }> {
  if (assertions.length === 0) {
    return { results: [], usage: NO_USAGE };
  }
  const judge = judgeSettings();
  const agent = resolveAgent(judge.agent);
  const root = await realpath(await mkdtemp(join(tmpdir(), 'eval-judge-')));
  try {
    const home = join(root, 'home');
    await mkdir(join(home, agent.configDir), { recursive: true, mode: 0o700 });
    if (process.env.EVAL_MODELS_JSON) {
      cpSync(
        process.env.EVAL_MODELS_JSON,
        join(home, agent.configDir, 'models.json'),
      );
    }
    const proc = await exec(
      agent.bin,
      [
        '--provider',
        judge.provider,
        '--model',
        judge.model,
        '--mode',
        'json',
        '-p',
        '--no-tools',
        '--no-skills',
        graderPrompt(assertions, input),
      ],
      {
        cwd: root,
        env: {
          TERM: 'dumb',
          HOME: home,
          PATH: process.env.PATH ?? '/usr/bin:/bin',
          [judge.keyVar]: process.env[judge.keyVar] ?? '',
        },
      },
    );
    const transcript = readTranscript(parseJsonLines(proc.stdout));
    return {
      results: parseVerdicts(assertions, transcript.finalText),
      usage: transcript.usage,
    };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
