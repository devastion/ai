import { execFileSync } from 'node:child_process';
import {
  mkdtempSync,
  mkdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vite-plus/test';
import { formatReport } from '../src/diagnostics/format.ts';
import type { Diagnostic } from '../src/diagnostics/parse.ts';
import {
  parseEslint,
  parseOxlint,
  parsePyright,
  parseRuff,
  parseTsc,
  parseTy,
  parseShellcheck,
} from '../src/diagnostics/parse.ts';
import {
  gitChangedFiles,
  isTarget,
  targetFiles,
} from '../src/diagnostics/targets.ts';

describe('parsers', () => {
  it('tsc', () => {
    expect(
      parseTsc(
        "a.ts(1,5): error TS2322: Type 'string' is not assignable to type 'number'.\nnoise\n",
      ),
    ).toEqual([
      {
        file: 'a.ts',
        line: 1,
        column: 5,
        severity: 'error',
        rule: 'TS2322',
        message: "Type 'string' is not assignable to type 'number'.",
        checker: 'tsc',
      },
    ]);
  });

  it('oxlint', () => {
    const out = JSON.stringify({
      diagnostics: [
        {
          message: '`debugger` statement is not allowed',
          code: 'eslint(no-debugger)',
          severity: 'error',
          filename: 'a.ts',
          labels: [{ span: { offset: 40, length: 9, line: 3, column: 1 } }],
        },
      ],
    });
    expect(parseOxlint(out)).toMatchObject([
      {
        file: 'a.ts',
        line: 3,
        column: 1,
        severity: 'error',
        rule: 'eslint(no-debugger)',
      },
    ]);
  });

  it('eslint', () => {
    const out = JSON.stringify([
      {
        filePath: '/p/a.js',
        messages: [
          {
            ruleId: 'no-undef',
            severity: 2,
            message: "'x' is not defined.",
            line: 2,
            column: 3,
          },
        ],
      },
    ]);
    expect(parseEslint(out)).toMatchObject([
      {
        file: '/p/a.js',
        line: 2,
        column: 3,
        severity: 'error',
        rule: 'no-undef',
      },
    ]);
  });

  it('ruff', () => {
    const out = JSON.stringify([
      {
        code: 'F821',
        message: 'Undefined name `x`',
        filename: '/p/a.py',
        location: { row: 2, column: 5 },
      },
    ]);
    expect(parseRuff(out)).toMatchObject([
      { file: '/p/a.py', line: 2, column: 5, rule: 'F821' },
    ]);
  });

  it('pyright (0-based positions, errors and warnings only)', () => {
    const out = JSON.stringify({
      generalDiagnostics: [
        {
          file: '/p/a.py',
          severity: 'error',
          message: '"x" is not defined',
          range: { start: { line: 1, character: 4 } },
          rule: 'reportUndefinedVariable',
        },
        {
          file: '/p/a.py',
          severity: 'information',
          message: 'info',
          range: { start: { line: 0, character: 0 } },
        },
      ],
    });
    expect(parsePyright(out)).toMatchObject([
      {
        line: 2,
        column: 5,
        severity: 'error',
        rule: 'reportUndefinedVariable',
      },
    ]);
  });

  it('ty', () => {
    expect(
      parseTy(
        'a.py:2:5: error[unresolved-reference] Name `x` used when not defined\nFound 1 diagnostic',
      ),
    ).toMatchObject([
      {
        file: 'a.py',
        line: 2,
        column: 5,
        severity: 'error',
        rule: 'unresolved-reference',
      },
    ]);
  });

  it('shellcheck', () => {
    const out = JSON.stringify({
      comments: [
        {
          file: 'run.sh',
          line: 3,
          column: 1,
          level: 'warning',
          code: 2164,
          message: "Use 'cd ... || exit' in case cd fails.",
        },
        { file: 'run.sh', line: 4, column: 1, level: 'info', code: 2086 },
      ],
    });
    expect(parseShellcheck(out)).toEqual([
      {
        file: 'run.sh',
        line: 3,
        column: 1,
        severity: 'warning',
        rule: 'SC2164',
        message: "Use 'cd ... || exit' in case cd fails.",
        checker: 'shellcheck',
      },
    ]);
  });

  it('returns nothing for crashed output', () => {
    expect(parseOxlint('panic: boom')).toEqual([]);
    expect(parseRuff('error: no such file')).toEqual([]);
  });
});

describe('targets', () => {
  const dir = realpathSync(
    mkdtempSync(join(process.env.TMPDIR ?? '/tmp', 'diag-')),
  );
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('matches files and directories', () => {
    expect(isTarget('/p/src/a.ts', ['/p/src'])).toBe(true);
    expect(isTarget('/p/srcx/a.ts', ['/p/src'])).toBe(false);
  });

  it('combines files touched this session with git changes', async () => {
    const git = (...args: Array<string>): string =>
      execFileSync(
        'git',
        ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args],
        { cwd: dir, encoding: 'utf8' },
      );
    git('init', '-q');
    mkdirSync(join(dir, 'src'));
    writeFileSync(join(dir, 'src/kept.ts'), '1');
    writeFileSync(join(dir, 'src/gone.ts'), '1');
    git('add', '.');
    git('commit', '-qm', 'init');
    writeFileSync(join(dir, 'src/kept.ts'), '2');
    writeFileSync(join(dir, 'new.ts'), '1');
    rmSync(join(dir, 'src/gone.ts'));
    expect((await gitChangedFiles(join(dir, 'src'))).sort()).toEqual([
      join(dir, 'new.ts'),
      join(dir, 'src/kept.ts'),
    ]);
    writeFileSync(join(dir, 'touched.ts'), '1');
    git('add', 'touched.ts');
    git('commit', '-qm', 'touched');
    expect(
      await targetFiles(
        dir,
        undefined,
        new Set([join(dir, 'touched.ts'), join(dir, 'deleted.ts')]),
      ),
    ).toEqual([
      join(dir, 'new.ts'),
      join(dir, 'src/kept.ts'),
      join(dir, 'touched.ts'),
    ]);
    expect(
      await targetFiles(dir, ['@src/kept.ts', 'missing.ts'], new Set()),
    ).toEqual([join(dir, 'src/kept.ts')]);
  });
});

function d(
  file: string,
  line: number,
  severity: 'error' | 'warning',
): Diagnostic {
  return {
    file,
    line,
    column: 1,
    severity,
    rule: 'R',
    message: 'm',
    checker: 'tsc',
  };
}

describe('report', () => {
  it('puts counts first, errors before warnings, and says when it truncates', () => {
    const report = formatReport({
      cwd: '/p',
      targets: ['/p/a.ts', '/p/b.ts'],
      runs: [
        { name: 'tsc', status: 'ok', exitCode: 2, diagnostics: [] },
        {
          name: 'oxlint',
          status: 'missing',
          exitCode: null,
          diagnostics: [],
          note: 'oxlint is not installed or not on PATH',
        },
      ],
      diagnostics: [
        d('/p/b.ts', 3, 'warning'),
        d('/p/a.ts', 9, 'error'),
        d('/p/a.ts', 2, 'error'),
      ],
      maxItems: 2,
    });
    expect(report.split('\n')).toEqual([
      'diagnostics: 2 errors, 1 warning in 2 files (2 target files; ran tsc)',
      'a.ts:2:1 error R (tsc): m',
      'a.ts:9:1 error R (tsc): m',
      '[truncated: showing 2 of 3; fix these and run diagnostics again]',
      'oxlint: missing: oxlint is not installed or not on PATH',
    ]);
  });
});
