import { describe, expect, it } from 'vite-plus/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  changedCoverage,
  formatCoverage,
  parseCoveragePy,
  parseHunks,
  parseIstanbul,
} from '../src/run-tests/coverage.ts';
import { formatReport } from '../src/run-tests/format.ts';
import { parseJunitXml, parseVitestJson } from '../src/run-tests/parse.ts';
import { buildCommand, specOf } from '../src/run-tests/runners.ts';
import type { CommandRequest } from '../src/run-tests/runners.ts';

const VITEST_JSON = JSON.stringify({
  numTotalTestSuites: 3,
  numPassedTestSuites: 0,
  numFailedTestSuites: 3,
  numPendingTestSuites: 0,
  numTotalTests: 2,
  numPassedTests: 1,
  numFailedTests: 1,
  numPendingTests: 0,
  numTodoTests: 0,
  success: false,
  testResults: [
    {
      assertionResults: [],
      status: 'failed',
      message:
        "Cannot find module './nope.ts' imported from /work/tests/broken.test.ts",
      name: '/work/tests/broken.test.ts',
    },
    {
      assertionResults: [
        {
          ancestorTitles: ['math'],
          fullName: 'math adds',
          status: 'failed',
          title: 'adds',
          failureMessages: [
            '\u001B[31mAssertionError: expected -1 to be 3 // Object.is equality\u001B[39m\n    at /work/tests/math.test.ts:4:40\n    at file:///node_modules/vitest/dist/run.js:1695:35',
          ],
          location: { line: 4, column: 3 },
        },
        {
          ancestorTitles: ['math'],
          fullName: 'math adds zero',
          status: 'passed',
          title: 'adds zero',
          failureMessages: [],
        },
      ],
      status: 'failed',
      message: '',
      name: '/work/tests/math.test.ts',
    },
  ],
});

const JUNIT_XML = `<?xml version="1.0" encoding="utf-8"?><testsuites name="pytest tests"><testsuite name="pytest" errors="0" failures="2" skipped="1" tests="5" time="0.023"><testcase classname="tests.test_a" name="test_ok" time="0.000" /><testcase classname="tests.test_a" name="test_bad" time="0.000"><failure message="AssertionError: x should be two&#10;assert 1 == 2">def test_bad():
        x = 1
&gt;       assert x == 2, "x should be two"
E       AssertionError: x should be two

tests/test_a.py:6: AssertionError</failure></testcase><testcase classname="tests.test_a" name="test_p[1]" time="0.000" /><testcase classname="tests.test_a.TestMath" name="test_p[2]" time="0.000"><failure message="assert 2 &lt; 2">n = 2
&gt;       assert n &lt; 2
E       assert 2 &lt; 2

tests/test_a.py:11: AssertionError</failure></testcase><testcase classname="tests.test_a" name="test_later" time="0.000"><skipped type="pytest.skip" message="later" /></testcase></testsuite></testsuites>`;

describe('parseVitestJson', () => {
  const report = parseVitestJson(VITEST_JSON);

  it('counts tests and files', () => {
    expect(report).toMatchObject({
      passed: 1,
      failed: 1,
      skipped: 0,
      files: 2,
    });
  });

  it('returns each failure with file, test, message and the assertion location', () => {
    expect(report?.failures).toEqual([
      {
        file: '/work/tests/broken.test.ts',
        test: '(the test file failed to run)',
        message:
          "Cannot find module './nope.ts' imported from /work/tests/broken.test.ts",
      },
      {
        file: '/work/tests/math.test.ts',
        test: 'math adds',
        message: 'AssertionError: expected -1 to be 3 // Object.is equality',
        location: { file: '/work/tests/math.test.ts', line: 4, column: 40 },
      },
    ]);
  });

  it('is undefined for output that is not a report', () => {
    expect(parseVitestJson('Error: no tests found')).toBeUndefined();
  });
});

describe('parseJunitXml', () => {
  const report = parseJunitXml(JUNIT_XML);

  it('counts tests and files', () => {
    expect(report).toMatchObject({
      passed: 2,
      failed: 2,
      skipped: 1,
      files: 1,
    });
  });

  it('derives the file from the classname and the location from the traceback', () => {
    expect(report?.failures).toEqual([
      {
        file: 'tests/test_a.py',
        test: 'test_bad',
        message: 'AssertionError: x should be two\nassert 1 == 2',
        location: { file: 'tests/test_a.py', line: 6 },
      },
      {
        file: 'tests/test_a.py',
        test: 'TestMath::test_p[2]',
        message: 'assert 2 < 2',
        location: { file: 'tests/test_a.py', line: 11 },
      },
    ]);
  });

  it('is undefined for output that is not a report', () => {
    expect(parseJunitXml('usage: pytest [options]')).toBeUndefined();
  });
});

describe('formatReport', () => {
  const report = parseVitestJson(VITEST_JSON);

  it('puts counts first, lists failures and says when it truncated', () => {
    if (!report) {
      throw new Error('fixture did not parse');
    }
    const text = formatReport({
      cwd: '/work',
      report,
      description: 'vp test run',
      maxItems: 1,
    });
    expect(text.split('\n')[0]).toBe(
      'run_tests: 1 failed, 1 passed, 0 skipped (2 tests in 2 files; vp test run)',
    );
    expect(text).toContain('FAIL tests/broken.test.ts');
    expect(text).not.toContain('math adds');
    expect(text).toContain('[truncated: showing 1 of 2 failures');
  });
});

describe('buildCommand', () => {
  const request: CommandRequest = {
    cwd: '/work',
    paths: [],
    tests: [],
    changed: [],
    override: undefined,
    reportFile: '/cache/report',
  };

  it('passes model input as single argv elements, never as shell text', () => {
    const plan = buildCommand(specOf('vitest'), {
      ...request,
      override: ['pnpm', 'exec', 'vitest'],
      paths: ['tests/a b; rm -rf x.test.ts'],
      tests: ['it works (really) | $(id)'],
    });
    expect(plan).toEqual({
      kind: 'run',
      argv: [
        'pnpm',
        'exec',
        'vitest',
        'run',
        '--includeTaskLocation',
        '--reporter=json',
        '--outputFile=/cache/report',
        String.raw`--testNamePattern=it works \(really\) \| \$\(id\)`,
        'tests/a b; rm -rf x.test.ts',
      ],
      description: 'vitest run on tests/a b; rm -rf x.test.ts',
    });
  });

  it('refuses a path or name that would be read as a runner option', () => {
    expect(
      buildCommand(specOf('pytest'), { ...request, paths: ['-p evil'] }),
    ).toMatchObject({ kind: 'refused' });
    expect(
      buildCommand(specOf('vp'), { ...request, tests: ['--config=x'] }),
    ).toMatchObject({ kind: 'refused' });
  });

  it('runs vitest on the tests related to the changed JS/TS files', () => {
    const plan = buildCommand(specOf('vp'), {
      ...request,
      override: ['vp', 'test'],
      changed: ['/work/src/a.ts', '/work/README.md', '/work/src/b.tsx'],
    });
    expect(plan).toMatchObject({
      kind: 'run',
      argv: [
        'vp',
        'test',
        'related',
        '--run',
        '--passWithNoTests',
        '--includeTaskLocation',
        '--reporter=json',
        '--outputFile=/cache/report',
        'src/a.ts',
        'src/b.tsx',
      ],
    });
  });

  it('asks for paths instead of running the whole pytest suite', () => {
    const plan = buildCommand(specOf('pytest'), request);
    expect(plan.kind).toBe('refused');
    expect(plan).toMatchObject({
      reason: expect.stringContaining('pass paths'),
    });
  });

  it('builds a pytest command from node ids and names', () => {
    expect(
      buildCommand(specOf('pytest'), {
        ...request,
        override: ['uv', 'run', 'pytest'],
        paths: ['/work/tests/test_a.py::test_bad'],
        tests: ['test_bad', 'test_p'],
      }),
    ).toMatchObject({
      kind: 'run',
      argv: [
        'uv',
        'run',
        'pytest',
        '-q',
        '--junitxml=/cache/report',
        '-ktest_bad or test_p',
        'tests/test_a.py::test_bad',
      ],
    });
  });
});

function lines(covered: Array<number>, uncovered: Array<number>) {
  return { covered: new Set(covered), uncovered: new Set(uncovered) };
}

describe('coverage', () => {
  it('reads istanbul JSON: a line is covered when any statement starting on it ran', () => {
    const map = parseIstanbul(
      JSON.stringify({
        'src/a.js': {
          statementMap: {
            '0': { start: { line: 1 }, end: { line: 1 } },
            '1': { start: { line: 2 }, end: { line: 2 } },
            '2': { start: { line: 2 }, end: { line: 2 } },
            '3': { start: { line: 3 }, end: { line: 3 } },
          },
          s: { '0': 1, '1': 0, '2': 4, '3': 0 },
        },
      }),
      '/nonexistent',
    );
    const lines = map?.get('/nonexistent/src/a.js');
    expect([...(lines?.covered ?? [])]).toEqual([1, 2]);
    expect([...(lines?.uncovered ?? [])]).toEqual([3]);
  });

  it('reads coverage.py JSON', () => {
    const map = parseCoveragePy(
      JSON.stringify({
        files: { 'calc.py': { executed_lines: [1, 2], missing_lines: [6] } },
      }),
      '/nonexistent',
    );
    expect(map?.get('/nonexistent/calc.py')).toEqual({
      covered: new Set([1, 2]),
      uncovered: new Set([6]),
    });
    expect(parseCoveragePy('not json', '/x')).toBeUndefined();
  });

  it('limits a tracked file to its changed lines and counts every line of an untracked one', async () => {
    const dir = realpathSync(
      mkdtempSync(join(process.env.TMPDIR ?? '/tmp', 'coverage-')),
    );
    try {
      const git = (...args: Array<string>): void => {
        execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
      };
      git('init', '-q');
      git('config', 'user.email', 't@example.com');
      git('config', 'user.name', 't');
      writeFileSync(join(dir, 'a.js'), 'one\ntwo\nthree\n');
      git('add', 'a.js');
      git('commit', '-qm', 'init');
      writeFileSync(join(dir, 'a.js'), 'one\nTWO\nthree\nfour\n');
      writeFileSync(join(dir, 'b.js'), 'x\ny\n');
      const result = await changedCoverage(
        'vitest-json',
        dir,
        [join(dir, 'a.js'), join(dir, 'b.js'), join(dir, 'c.js')],
        new Map([
          [join(dir, 'a.js'), lines([1, 2], [3, 4])],
          [join(dir, 'b.js'), lines([], [1, 2])],
        ]),
      );
      expect(result).toEqual([
        { file: join(dir, 'a.js'), changed: 2, uncovered: [4], loaded: true },
        {
          file: join(dir, 'b.js'),
          changed: 2,
          uncovered: [1, 2],
          loaded: false,
        },
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('turns zero-context diff hunks into added line numbers', () => {
    const diff = [
      'diff --git a/a.js b/a.js',
      '@@ -3 +3 @@',
      '@@ -10,0 +11,3 @@ function x() {',
      '@@ -20,2 +23,0 @@',
    ].join('\n');
    expect(parseHunks(diff)).toEqual([3, 11, 12, 13]);
  });

  it('formats uncovered lines as ranges, files no test loaded, and the totals first', () => {
    const text = formatCoverage(
      '/p',
      [
        {
          file: '/p/src/a.js',
          changed: 6,
          uncovered: [4, 5, 6, 9],
          loaded: true,
        },
        { file: '/p/src/b.js', changed: 2, uncovered: [1, 2], loaded: false },
        { file: '/p/src/c.js', changed: 3, uncovered: [], loaded: true },
      ],
      20,
    );
    expect(text.split('\n')).toEqual([
      'coverage of changed lines: 4 of 9 changed executable lines in 2 files not run by these tests; 1 changed file not loaded at all',
      'src/a.js: 4 of 6 uncovered: L4-6, L9',
      'src/b.js: not loaded by these tests',
      'src/c.js: all 3 covered',
    ]);
  });
});
