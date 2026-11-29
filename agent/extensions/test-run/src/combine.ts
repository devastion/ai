import { isAbsolute, relative, resolve } from 'node:path';

import { emitMetric, TEST_RUN_RESULT_EVENT } from '@devastion/pi-lib';
import type { TestRunResult } from '@devastion/pi-lib';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import type { Config } from './config.ts';
import { formatNoReport, formatReport, formatStrayExit } from './format.ts';
import type { Details, Summary } from './format.ts';
import type { Outcome } from './run.ts';
import type { RootFailures } from './state.ts';
import type { Failure } from './types.ts';

export type ToolResult = {
  content: Array<{ type: 'text'; text: string }>;
  details: Details;
  isError: boolean;
};

type Reported = Extract<Outcome, { kind: 'report' }>;
type Broken = Extract<Outcome, { kind: 'no-report' }>;

const ZERO: Summary = { failed: 0, passed: 0, skipped: 0, durationMs: 0 };

export function result(text: string, details: Details, isError: boolean): ToolResult {
  return { content: [{ type: 'text', text }], details, isError };
}

export function emptyDetails(runner: string, roots: readonly string[]): Details {
  return { runner, roots, summary: ZERO, failures: [], reportPaths: [] };
}

function unique<T>(items: readonly T[]): T[] {
  return [...new Set(items)];
}

function displayFile(cwd: string, root: string, file: string): string {
  return isAbsolute(file) ? file : relative(cwd, resolve(root, file));
}

function total(outcomes: readonly Reported[], pick: (outcome: Reported) => number): number {
  return outcomes.reduce((sum, outcome) => sum + pick(outcome), 0);
}

function sumOf(outcomes: readonly Reported[]): Summary {
  return {
    failed: total(outcomes, (o) => o.parsed.failed),
    passed: total(outcomes, (o) => o.parsed.passed),
    skipped: total(outcomes, (o) => o.parsed.skipped),
    durationMs: total(outcomes, (o) => o.durationMs),
  };
}

/** Publishes the summary on the event bus and as a metric. */
export function publish(
  pi: ExtensionAPI,
  runner: string,
  summary: Summary,
  failures: readonly Failure[],
): void {
  const payload: TestRunResult = {
    runner,
    failed: summary.failed,
    passed: summary.passed,
    skipped: summary.skipped,
    durationMs: summary.durationMs,
    failures: failures.map(({ file, line, name }) => ({ file, line, name })),
  };
  try {
    pi.events.emit(TEST_RUN_RESULT_EVENT, payload);
  } catch {
    // a listener that throws must not fail the tool
  }
  emitMetric(pi.events, 'test-run', 'result', {
    runner,
    failed: summary.failed,
    passed: summary.passed,
    durationMs: summary.durationMs,
  });
}

export type Combined = {
  readonly result: ToolResult;
  /** Failures to keep for `failed: true`: this run's, plus the old ones of roots that did not report. */
  readonly lastFailures: readonly RootFailures[];
  readonly published:
    | { readonly runner: string; readonly summary: Summary; readonly failures: readonly Failure[] }
    | undefined;
};

export type CombineInput = {
  readonly cwd: string;
  readonly config: Config;
  readonly outcomes: ReadonlyArray<Exclude<Outcome, { kind: 'aborted' }>>;
  readonly unsupported: readonly string[];
  readonly previous: readonly RootFailures[];
};

/** Merges the outcomes of every root into one tool result. */
export function combine(input: CombineInput): Combined {
  const { cwd, config, outcomes } = input;
  const reports = outcomes.filter((outcome): outcome is Reported => outcome.kind === 'report');
  const broken = outcomes.filter((outcome): outcome is Broken => outcome.kind === 'no-report');
  const runner = unique(outcomes.map((outcome) => outcome.plan.runner)).join(' + ');
  const failures: Failure[] = reports.flatMap((outcome) =>
    outcome.parsed.failures.map((failure) => ({
      ...failure,
      file: displayFile(cwd, outcome.plan.root, failure.file),
    })),
  );
  const summary = sumOf(reports);
  const reportPaths = reports.map((outcome) => outcome.reportPath);
  function label(root: string): string[] {
    return outcomes.length > 1 ? [`${relative(cwd, root) || '.'}:`] : [];
  }
  const parts = [
    ...(reports.length > 0
      ? [
          formatReport({
            runner,
            summary,
            failures,
            reportPaths,
            maxFailures: config.maxFailures,
            messageLines: config.messageLines,
          }),
        ]
      : []),
    ...reports.flatMap((outcome) =>
      outcome.strayExit === undefined
        ? []
        : [
            [
              ...label(outcome.plan.root),
              formatStrayExit(outcome.strayExit.output, outcome.strayExit.code),
            ].join('\n'),
          ],
    ),
    ...broken.map((outcome) =>
      [...label(outcome.plan.root), formatNoReport(outcome.output, outcome.reason)].join('\n'),
    ),
    ...input.unsupported,
  ];
  const isError =
    broken.length > 0 ||
    reports.some((outcome) => outcome.strayExit !== undefined) ||
    failures.some((failure) => failure.loadError);
  return {
    result: result(
      parts.join('\n\n'),
      {
        runner,
        roots: outcomes.map((outcome) => outcome.plan.root),
        summary,
        failures: failures.map(({ file, line, name, message }) => ({ file, line, name, message })),
        reportPaths,
      },
      isError,
    ),
    lastFailures: [
      ...input.previous.filter((entry) =>
        broken.some((outcome) => outcome.plan.root === entry.root),
      ),
      ...reports.map((outcome) => ({
        root: outcome.plan.root,
        runner: outcome.plan.runner,
        failures: outcome.parsed.failures,
      })),
    ],
    published: reports.length > 0 ? { runner, summary, failures } : undefined,
  };
}
