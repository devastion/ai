// The run_tests tool: runs the relevant tests with the project's runner and returns the failures compactly.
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
import { buildCommand, chooseRunner } from './runners.ts';

/** The most failures kept in a result's details (for rendering and scripts); the text is capped by maxItems. */
const MAX_DETAILS = 200;
const TAIL_CHARS = 1500;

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
});

export interface RunTestsDetails {
  runner: string;
  /** The command that ran, as argv; empty when none ran. */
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

export function registerRunTests(
  pi: ExtensionAPI,
  options: () => RunTestsOptions,
  touched: ReadonlySet<string>,
): void {
  pi.registerTool({
    name: 'run_tests',
    label: 'Run tests',
    description:
      'Runs tests (vitest, vp test, pytest) and returns counts first, then only the failures as test, file:line and message. With no arguments it runs the tests related to the files you changed (vitest and vp test; pytest needs paths or tests). Output is bounded, and says when it was truncated.',
    promptSnippet: 'Run relevant tests and get only the failures',
    promptGuidelines: [
      'After changing code that has tests, use run_tests (not bash) to run the related tests and fix every failure before saying the work is done.',
    ],
    parameters,
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      const opts = options();
      const cwd = ctx.cwd;
      const paths = params.paths ?? [];
      const tests = params.tests ?? [];
      const spec = chooseRunner(cwd, params.runner ?? opts.runner, paths);
      if (!spec) {
        return {
          content: [
            text(
              'run_tests: no test runner detected (looked for vite-plus or vitest in package.json, a vitest config, pytest.ini, conftest.py or a pytest table in pyproject.toml). Set "runner" under "run_tests" in the tools options, or pass runner.',
            ),
          ],
          details: emptyDetails('none'),
        };
      }
      const changed =
        paths.length === 0 && spec.report === 'vitest-json'
          ? await targetFiles(cwd, undefined, touched)
          : [];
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
          return {
            content: [text(`run_tests: ${plan.reason}`)],
            details: emptyDetails(spec.name),
          };
        }
        const run = await runCommand(
          plan.argv,
          cwd,
          opts.timeoutSeconds * 1000,
          signal,
        );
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
          return {
            content: [
              text(
                `run_tests: ${spec.name} did not report (${why}; ${plan.description})${output === '' ? '' : `\n${output.slice(-TAIL_CHARS)}`}`,
              ),
            ],
            details: { ...emptyDetails(spec.name), command: plan.argv },
          };
        }
        const details: RunTestsDetails = {
          runner: spec.name,
          command: plan.argv,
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
        };
        return {
          content: [
            text(
              formatReport({
                cwd,
                report,
                description: plan.description,
                maxItems: opts.maxItems,
              }),
            ),
          ],
          details,
        };
      } finally {
        await rm(workDir, { recursive: true, force: true });
      }
    },
  });
}
