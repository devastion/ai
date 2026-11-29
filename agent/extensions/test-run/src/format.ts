import { stripVTControlCharacters } from 'node:util';

import type { Failure } from './types.ts';

export type Summary = {
  readonly failed: number;
  readonly passed: number;
  readonly skipped: number;
  readonly durationMs: number;
};

/** The `details` of every `test_run` result, whatever the outcome. */
export type Details = {
  readonly runner: string;
  readonly roots: readonly string[];
  readonly summary: Summary;
  readonly failures: ReadonlyArray<{
    readonly file: string;
    readonly line: number | undefined;
    readonly name: string;
    readonly message: string;
  }>;
  readonly reportPaths: readonly string[];
};

export const OUTPUT_TAIL_LINES = 40;
const MS_PER_SECOND = 1000;

export function stripAnsi(text: string): string {
  return stripVTControlCharacters(text);
}

/** `12.3s`. */
export function formatDuration(ms: number): string {
  return `${(ms / MS_PER_SECOND).toFixed(1)}s`;
}

export function formatSummary(runner: string, summary: Summary): string {
  const parts = [
    runner,
    ...(summary.failed > 0 ? [`${String(summary.failed)} failed`] : []),
    `${String(summary.passed)} passed`,
    ...(summary.skipped > 0 ? [`${String(summary.skipped)} skipped`] : []),
    formatDuration(summary.durationMs),
  ];
  return parts.join(' · ');
}

/** `FAIL path:line name`, the first `messageLines` lines of the message, and the project frames. */
export function formatFailure(failure: Failure, messageLines: number): string {
  const where =
    failure.line === undefined ? failure.file : `${failure.file}:${String(failure.line)}`;
  const lines = stripAnsi(failure.message).split('\n');
  const shown = lines.slice(0, messageLines).map((line) => `  ${line}`.trimEnd());
  return [
    `FAIL ${where} ${failure.name}`,
    ...shown,
    ...(lines.length > messageLines ? ['  …'] : []),
    ...failure.frames.map((frame) => `  at ${frame}`),
  ].join('\n');
}

export type ReportInput = {
  readonly runner: string;
  readonly summary: Summary;
  readonly failures: readonly Failure[];
  readonly reportPaths: readonly string[];
  readonly maxFailures: number;
  readonly messageLines: number;
};

/** The summary line, then each failure. All tests passing gives the summary only. */
export function formatReport(input: ReportInput): string {
  const { failures, maxFailures } = input;
  const blocks = failures
    .slice(0, maxFailures)
    .map((failure) => formatFailure(failure, input.messageLines));
  const more = failures.length - maxFailures;
  return [
    formatSummary(input.runner, input.summary),
    ...blocks,
    ...(more > 0
      ? [`${String(more)} more failures; full report: ${input.reportPaths.join(', ')}`]
      : []),
  ].join('\n\n');
}

/** The runner exited non-zero although the report lists no failure: the exit code and the output tail. */
export function formatStrayExit(output: string, code: number | null): string {
  const lines = stripAnsi(output).trimEnd().split('\n');
  const tail = lines.slice(-OUTPUT_TAIL_LINES).join('\n').trim();
  const verdict = `exit ${String(code)}: the runner failed although the report lists no failing test`;
  return tail === '' ? verdict : `${tail}\n${verdict}`;
}

/** The tail of the runner's output and why no usable report exists. */
export function formatNoReport(output: string, reason: string): string {
  const lines = stripAnsi(output).trimEnd().split('\n');
  const tail = lines.slice(-OUTPUT_TAIL_LINES).join('\n').trim();
  const verdict = `no report produced (${reason})`;
  return tail === '' ? verdict : `${tail}\n${verdict}`;
}
