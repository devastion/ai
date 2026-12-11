import { cpSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { RunOutcome } from './run.ts';
import type { Transcript } from './transcript.ts';

export const OUTPUTS_DIRNAME = 'outputs';
export const TRANSCRIPT_FILE = 'transcript.md';
export const TIMING_FILE = 'timing.json';
export const METRICS_FILE = 'metrics.json';
const FINAL_ANSWER_FILE = 'final_answer.md';
const DIFF_FILE = 'workspace_changes.txt';
const WORKSPACE_DIRNAME = 'workspace';
const SKIPPED_DIRS = new Set(['.git', 'node_modules']);
const RESULT_LIMIT = 4000;

interface Timing {
  total_tokens: number;
  duration_ms: number;
  total_duration_seconds: number;
  executor_start: string;
  executor_end: string;
  executor_duration_seconds: number;
  total_cost_usd: number;
  grader_start?: string;
  grader_end?: string;
  grader_duration_seconds?: number;
}

const fence = (text: string, lang = ''): string => {
  const ticks = text.includes('```') ? '````' : '```';
  return `${ticks}${lang}\n${text}\n${ticks}`;
};

export function renderTranscript(
  prompt: string,
  transcript: Transcript,
  stderr: string,
): string {
  const steps = transcript.toolCalls.map((call, index) => {
    const result =
      call.resultText.length > RESULT_LIMIT
        ? `${call.resultText.slice(0, RESULT_LIMIT)}\n… (${call.resultText.length - RESULT_LIMIT} more characters)`
        : call.resultText;
    return [
      `### Step ${index + 1}: ${call.name}${call.isError ? ' (error)' : ''}`,
      '',
      'Arguments:',
      '',
      fence(JSON.stringify(call.args, null, 2), 'json'),
      '',
      'Result:',
      '',
      fence(result),
    ].join('\n');
  });
  return [
    '# Transcript',
    '',
    '## Eval Prompt',
    '',
    prompt,
    '',
    '## Steps',
    '',
    steps.join('\n\n') || '(no tool calls)',
    '',
    '## Final Answer',
    '',
    transcript.finalText || '(empty)',
    ...(transcript.providerError === undefined
      ? []
      : ['', '## Provider Error', '', transcript.providerError]),
    ...(stderr.trim()
      ? ['', '## Stderr', '', fence(stderr.slice(-RESULT_LIMIT))]
      : []),
    '',
  ].join('\n');
}

export async function writeRunArtifacts(options: {
  runDir: string;
  workspace: string;
  prompt: string;
  outcome: RunOutcome;
  diff: string;
  filesCreated: ReadonlyArray<string>;
  ignore: ReadonlyArray<string>;
}): Promise<void> {
  const { runDir, outcome } = options;
  const { transcript } = outcome;
  const outputs = join(runDir, OUTPUTS_DIRNAME);
  await mkdir(outputs, { recursive: true });
  const finalAnswer = transcript.finalText;
  await writeFile(join(outputs, FINAL_ANSWER_FILE), `${finalAnswer}\n`);
  await writeFile(join(outputs, DIFF_FILE), options.diff);
  cpSync(options.workspace, join(outputs, WORKSPACE_DIRNAME), {
    recursive: true,
    filter: (path) =>
      !SKIPPED_DIRS.has(basename(path)) &&
      !options.ignore.includes(basename(path)),
  });
  const rendered = renderTranscript(
    options.prompt,
    transcript,
    outcome.proc.stderr,
  );
  await writeFile(join(runDir, TRANSCRIPT_FILE), rendered);
  const toolCalls: Record<string, number> = {};
  for (const call of transcript.toolCalls) {
    toolCalls[call.name] = (toolCalls[call.name] ?? 0) + 1;
  }
  const metrics = {
    tool_calls: toolCalls,
    total_tool_calls: transcript.toolCalls.length,
    total_steps: transcript.turns,
    files_created: options.filesCreated,
    errors_encountered:
      transcript.toolCalls.filter((call) => call.isError).length +
      (transcript.providerError === undefined ? 0 : 1),
    output_chars: finalAnswer.length + options.diff.length,
    transcript_chars: rendered.length,
  };
  await writeFile(
    join(outputs, METRICS_FILE),
    `${JSON.stringify(metrics, null, 2)}\n`,
  );
  const seconds = outcome.durationMs / 1000;
  const timing: Timing = {
    total_tokens: transcript.usage.totalTokens,
    duration_ms: outcome.durationMs,
    total_duration_seconds: Math.round(seconds * 10) / 10,
    executor_start: outcome.startedAt.toISOString(),
    executor_end: outcome.endedAt.toISOString(),
    executor_duration_seconds: Math.round(seconds * 10) / 10,
    total_cost_usd: transcript.usage.cost,
  };
  await writeFile(
    join(runDir, TIMING_FILE),
    `${JSON.stringify(timing, null, 2)}\n`,
  );
}
