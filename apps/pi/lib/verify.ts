import { asRecord } from '@devastion/shared/json';

import type { Check } from './criteria.ts';

export const maxVerifyAttempts = 3;

export interface CheckRun extends Check {
  exitCode: number | undefined;
  output: string;
}

export type RunMessage = {
  role: string;
  content?: unknown;
  toolCallId?: string;
  toolName?: string;
  isError?: boolean;
};

// The last lines are where test runners and compilers put the failure summary.
export function tail(output: string, lines = 30, chars = 2000): string {
  return output
    .trimEnd()
    .split(/\r?\n/u)
    .slice(-lines)
    .join('\n')
    .slice(-chars);
}

export function passedRun(run: CheckRun): boolean {
  return run.exitCode === 0;
}

function parts(content: unknown): Array<Record<string, unknown>> {
  const list: unknown = content;
  return Array.isArray(list)
    ? list.flatMap((part: unknown) => {
        const record = asRecord(part);
        return record ? [record] : [];
      })
    : [];
}

function textOf(content: unknown): string {
  return parts(content)
    .flatMap((part) =>
      part.type === 'text' && typeof part.text === 'string' ? [part.text] : [],
    )
    .join('\n');
}

function bashCommands(content: unknown): Map<string, string> {
  const commands = new Map<string, string>();
  for (const part of parts(content)) {
    const args = asRecord(part.arguments);
    if (
      part.type === 'toolCall' &&
      typeof part.id === 'string' &&
      part.name === 'bash' &&
      typeof args?.command === 'string'
    ) {
      commands.set(part.id, args.command.trim());
    }
  }
  return commands;
}

// pi appends "Command exited with code N" to a failed bash result.
function exitCodeOf(text: string, isError: boolean): number | undefined {
  const match = /Command exited with code (\d+)/u.exec(text);
  if (match?.[1] !== undefined) {
    return Number(match[1]);
  }
  return isError ? undefined : 0;
}

// Runs come from pi's own tool messages, so the model's text cannot fake a
// pass. Only bash calls whose command matches a listed check count.
export function collectRuns(
  messages: ReadonlyArray<RunMessage>,
  checks: ReadonlyArray<Check>,
): Array<CheckRun> {
  const commands = new Map<string, string>();
  for (const message of messages) {
    if (message.role === 'assistant') {
      for (const [id, command] of bashCommands(message.content)) {
        commands.set(id, command);
      }
    }
  }
  const latest = new Map<number, CheckRun>();
  for (const message of messages) {
    if (message.role !== 'toolResult' || message.toolName !== 'bash') {
      continue;
    }
    const command = commands.get(message.toolCallId ?? '');
    const check = checks.find((item) => item.command === command);
    if (!check) {
      continue;
    }
    const text = textOf(message.content);
    latest.set(check.n, {
      n: check.n,
      command: check.command,
      exitCode: exitCodeOf(text, message.isError === true),
      output: text,
    });
  }
  return [...latest.values()].toSorted((a, b) => a.n - b.n);
}

// Compacted failures go back to the model as the verify artifact.
export function failureReport(
  runs: ReadonlyArray<CheckRun>,
  attempt: number,
): string {
  const failed = runs.filter((run) => !passedRun(run));
  return [
    `[CHECKS] ${failed.length} of ${runs.length} acceptance checks failed (attempt ${attempt} of ${maxVerifyAttempts}).`,
    ...failed.map(
      (run) =>
        `AC-${run.n} \`${run.command}\` exited ${run.exitCode ?? '?'}:\n\`\`\`\n${tail(run.output) || '(no output)'}\n\`\`\``,
    ),
  ].join('\n\n');
}

// Evidence kept per criterion: the command, its exit code and the last output line.
export function runMarkers(runs: ReadonlyArray<CheckRun>) {
  return runs.map((run) => {
    const last = tail(run.output, 1, 200);
    return {
      n: run.n,
      result: passedRun(run) ? ('PASS' as const) : ('FAIL' as const),
      evidence:
        `\`${run.command}\` → exit ${run.exitCode ?? '?'}${last ? `: ${last}` : ''}`.slice(
          0,
          500,
        ),
    };
  });
}

// Task notes keep the command, exit code and output tail for each run.
export function evidenceNotes(
  runs: ReadonlyArray<CheckRun>,
  rev: string,
): string {
  return [
    `Checks at ${rev.slice(0, 12) || 'unknown revision'}:`,
    ...runs.map(
      (run) =>
        `- AC-${run.n} \`${run.command}\` exit ${run.exitCode ?? '?'}\n${tail(
          run.output,
          10,
          800,
        )
          .split('\n')
          .map((line) => `  ${line}`)
          .join('\n')}`,
    ),
  ].join('\n');
}
