import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { getCacheDir } from '@earendil-works/pi-coding-agent';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import { RUNNERS } from '../config.ts';
import type { RunTestsOptions } from '../config.ts';
import { targetFiles } from '../diagnostics/targets.ts';
import { runCommand } from '../exec.ts';
import { formatReport, locationText } from './format.ts';
import { parseJunitXml, parseVitestJson } from './parse.ts';
import type { TestReport } from './parse.ts';
import type { ReportFormat } from './runners.ts';
import {
  changedCoverage,
  coverageArgs,
  formatCoverage,
  readCoverage,
} from './coverage.ts';
import type { FileCoverage } from './coverage.ts';
import {
  buildCommand,
  chooseRunner,
  isPythonPath,
  isScriptPath,
} from './runners.ts';

const MAX_DETAILS = 200;
const TAIL_CHARS = 1500;
const COVERAGE_HINT =
  'vitest and vp test need @vitest/coverage-v8 (or -istanbul) installed; pytest needs pytest-cov';

const parameters = Type.Object({
  paths: Type.Optional(
    Type.Array(Type.String(), {
      description:
        'Test files or directories to run (pytest also takes node ids such as tests/test_a.py::test_b). Default: vitest runs the tests related to the files changed in this session and by git; pytest requires paths or tests.',
    }),
  ),
  tests: Type.Optional(
    Type.Array(Type.String(), {
      description:
        'Run only tests whose name contains one of these (vitest: matched literally against the full name; pytest: -k names).',
    }),
  ),
  runner: Type.Optional(
    Type.Union(
      RUNNERS.map((runner) => Type.Literal(runner)),
      { description: 'Override the detected runner.' },
    ),
  ),
  coverage: Type.Optional(
    Type.Boolean({
      description:
        'Also report which changed lines of the changed source files these tests do not run (needs @vitest/coverage-v8 or -istanbul, or pytest-cov).',
    }),
  ),
});

export interface RunTestsDetails {
  runner: string;
  command: Array<string>;
  passed: number;
  failed: number;
  skipped: number;
  files: number;
  failures: Array<{
    file: string;
    test: string;
    message: string;
    location: string | undefined;
  }>;
  coverage?: Array<FileCoverage>;
}

interface TextContent {
  type: 'text';
  text: string;
}

function text(value: string): TextContent {
  return { type: 'text', text: value };
}

function emptyDetails(runner: string): RunTestsDetails {
  return {
    runner,
    command: [],
    passed: 0,
    failed: 0,
    skipped: 0,
    files: 0,
    failures: [],
  };
}

export interface TestsRequest {
  cwd: string;
  paths: ReadonlyArray<string>;
  tests: ReadonlyArray<string>;
  runner: RunTestsOptions['runner'];
  changed: () => Promise<Array<string>>;
  options: RunTestsOptions;
  signal: AbortSignal | undefined;
  coverage?: boolean;
}

export interface TestsOutcome {
  text: string;
  details: RunTestsDetails;
  reported: boolean;
}

function unreported(message: string, details: RunTestsDetails): TestsOutcome {
  return { text: `run_tests: ${message}`, details, reported: false };
}

export async function runTests(request: TestsRequest): Promise<TestsOutcome> {
  const { cwd, paths, tests, options: opts, signal } = request;
  const spec = chooseRunner(cwd, request.runner, paths);
  if (!spec) {
    return unreported(
      'no test runner detected (looked for vite-plus or vitest in package.json, a vitest config, pytest.ini, conftest.py or a pytest table in pyproject.toml). Set "runner" under "run_tests" in the tools options, or pass runner.',
      emptyDetails('none'),
    );
  }
  const coverage = request.coverage === true;
  const changed =
    coverage || (paths.length === 0 && spec.report === 'vitest-json')
      ? await request.changed()
      : [];
  const measured = changed.filter(
    (file) =>
      !relative(cwd, file).startsWith('..') &&
      (spec.report === 'junit-xml' ? isPythonPath(file) : isScriptPath(file)),
  );
  const cacheDir = join(getCacheDir(), 'extensions', 'tools');
  await mkdir(cacheDir, { recursive: true });
  const workDir = await mkdtemp(join(cacheDir, 'run-tests-'));
  try {
    const reportFile = join(workDir, 'report');
    const plan = buildCommand(spec, {
      cwd,
      paths,
      tests,
      changed,
      override: opts.commands[spec.name],
      reportFile,
    });
    if (plan.kind === 'refused') {
      return unreported(plan.reason, emptyDetails(spec.name));
    }
    const coverageDir = join(workDir, 'coverage');
    const argv =
      coverage && measured.length > 0
        ? [
            ...plan.argv,
            ...coverageArgs(spec.report, coverageDir, cwd, measured),
          ]
        : plan.argv;
    const run = await runCommand(argv, cwd, opts.timeoutSeconds * 1000, signal);
    const raw = await readFile(reportFile, 'utf8').catch(() => '');
    const report: TestReport | undefined =
      run.status === 'exit'
        ? spec.report === 'junit-xml'
          ? parseJunitXml(raw)
          : parseVitestJson(raw)
        : undefined;
    if (!report) {
      const output = `${run.stdout}\n${run.stderr}`.trim();
      const why =
        run.status === 'exit'
          ? `exited with code ${run.exitCode} without a test report`
          : `${run.status}: ${run.note ?? ''}`;
      const hint = coverage ? `\ncoverage was requested: ${COVERAGE_HINT}` : '';
      return unreported(
        `${spec.name} did not report (${why}; ${plan.description})${output === '' ? '' : `\n${output.slice(-TAIL_CHARS)}`}${hint}`,
        { ...emptyDetails(spec.name), command: argv },
      );
    }
    const coverageResult = coverage
      ? await coverageSection(
          spec.report,
          coverageDir,
          cwd,
          measured,
          run.stderr,
          opts.maxItems,
        )
      : undefined;
    const details: RunTestsDetails = {
      runner: spec.name,
      command: argv,
      passed: report.passed,
      failed: report.failed,
      skipped: report.skipped,
      files: report.files,
      failures: report.failures.slice(0, MAX_DETAILS).map((failure) => ({
        file: relative(cwd, failure.file) || failure.file,
        test: failure.test,
        message: failure.message,
        location: failure.location ? locationText(cwd, failure) : undefined,
      })),
      ...(coverageResult?.files && { coverage: coverageResult.files }),
    };
    const summary = formatReport({
      cwd,
      report,
      description: plan.description,
      maxItems: opts.maxItems,
    });
    return {
      text:
        coverageResult === undefined
          ? summary
          : `${summary}\n${coverageResult.text}`,
      details,
      reported: true,
    };
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}

async function coverageSection(
  report: ReportFormat,
  dir: string,
  cwd: string,
  measured: ReadonlyArray<string>,
  stderr: string,
  maxItems: number,
): Promise<{ text: string; files?: Array<FileCoverage> }> {
  if (measured.length === 0) {
    return {
      text: 'coverage: no changed source files to measure (nothing changed by write/edit in this session or reported by git)',
    };
  }
  const map = await readCoverage(report, dir, cwd);
  if (!map) {
    const tail = stderr.trim().split('\n').slice(-5).join('\n');
    return {
      text: `coverage: no coverage report (${COVERAGE_HINT})${tail === '' ? '' : `\n${tail}`}`,
    };
  }
  const files = await changedCoverage(report, cwd, measured, map);
  return { text: formatCoverage(cwd, files, maxItems), files };
}

export function registerRunTests(
  pi: ExtensionAPI,
  options: () => RunTestsOptions,
  touched: ReadonlySet<string>,
): void {
  pi.registerTool({
    name: 'run_tests',
    label: 'Run tests',
    description:
      'Runs tests (vitest, vp test, pytest) and returns counts first, then only the failures as test, file:line and message. With no arguments it runs the tests related to the files you changed (vitest and vp test; pytest needs paths or tests). With coverage, it also lists the changed lines those tests do not run. Output is bounded, and says when it was truncated.',
    promptSnippet: 'Run relevant tests and get only the failures',
    promptGuidelines: [
      'After changing code that has tests, use run_tests (not bash) to run the related tests and fix every failure before saying the work is done.',
    ],
    parameters,
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      const opts = options();
      const cwd = ctx.cwd;
      const outcome = await runTests({
        cwd,
        paths: params.paths ?? [],
        tests: params.tests ?? [],
        runner: params.runner ?? opts.runner,
        changed: () => targetFiles(cwd, undefined, touched),
        options: opts,
        signal,
        coverage: params.coverage === true,
      });
      return { content: [text(outcome.text)], details: outcome.details };
    },
  });
}
