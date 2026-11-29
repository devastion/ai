/* oxlint-disable vitest/prefer-to-be-truthy, vitest/prefer-to-be -- booleans are asserted strictly with toStrictEqual, per AGENTS.md */
import { describe, expect, it } from 'vitest';

import { escapeRegExp, rerunSelection, runnerArgs } from '../src/command.ts';
import type { ArgsInput } from '../src/command.ts';
import type { Detected } from '../src/detect.ts';
import { expandOverride, invocation, overrideInvocation, resolveBinary, resolveLauncher } from '../src/launcher.ts';
import type { Failure } from '../src/types.ts';

const BASE: ArgsInput = {
  runner: 'vitest',
  report: '/t/r',
  targets: [],
  namePattern: undefined,
  onlyFailed: false,
  nodeGlobs: [],
};

function detected(overrides: Partial<Detected> = {}): Detected {
  return { runner: 'vitest', root: '/r', pm: 'npm', uv: false, nodeGlobs: [], ...overrides };
}

function failure(overrides: Partial<Failure>): Failure {
  return {
    file: 'a.test.ts',
    line: 1,
    name: 'a › b.c',
    title: 'b.c',
    fullName: 'a b.c',
    message: '',
    frames: [],
    loadError: false,
    ...overrides,
  };
}

describe('runnerArgs', () => {
  it('builds the vitest command with the json reporter and task locations', () => {
    expect(runnerArgs({ ...BASE, targets: ['src/a.test.ts'], namePattern: 'adds' })).toStrictEqual([
      'run',
      '--reporter=json',
      '--outputFile=/t/r',
      '--includeTaskLocation',
      '-t',
      'adds',
      'src/a.test.ts',
    ]);
  });

  it('builds the jest command', () => {
    expect(runnerArgs({ ...BASE, runner: 'jest', onlyFailed: true, namePattern: 'x' })).toStrictEqual([
      '--ci',
      '--json',
      '--outputFile=/t/r',
      '--testLocationInResults',
      '--onlyFailures',
      '-t',
      'x',
    ]);
  });

  it('builds the node command with the script globs unless targets are given', () => {
    const node: ArgsInput = { ...BASE, runner: 'node', nodeGlobs: ['test/*.js'] };
    expect(runnerArgs(node)).toStrictEqual([
      '--test',
      '--test-reporter=junit',
      '--test-reporter-destination=/t/r',
      'test/*.js',
    ]);
    expect(runnerArgs({ ...node, targets: ['a.js'], namePattern: 'n' })).toStrictEqual([
      '--test',
      '--test-reporter=junit',
      '--test-reporter-destination=/t/r',
      '--test-name-pattern=n',
      'a.js',
    ]);
  });

  it('builds the pytest command', () => {
    expect(
      runnerArgs({ ...BASE, runner: 'pytest', onlyFailed: true, namePattern: 'a or b', targets: ['t.py'] }),
    ).toStrictEqual(['--junitxml=/t/r', '-o', 'junit_family=xunit1', '-q', '--lf', '-k', 'a or b', 't.py']);
  });
});

describe('rerunSelection', () => {
  it('uses the failure caches of jest and pytest', () => {
    expect(rerunSelection('jest', [failure({})])).toStrictEqual({
      targets: [],
      namePattern: undefined,
      onlyFailed: true,
    });
    expect(rerunSelection('pytest', [failure({})]).onlyFailed).toStrictEqual(true);
  });

  it('gives vitest the files and an escaped alternation of full names', () => {
    const selection = rerunSelection('vitest', [failure({}), failure({ file: 'b.test.ts', fullName: 'c (d)' })]);
    expect(selection.targets).toStrictEqual(['a.test.ts', 'b.test.ts']);
    expect(selection.namePattern).toBe(String.raw`(?:a b\.c|c \(d\))`);
  });

  it('gives node the titles, and only files when a load error is among the failures', () => {
    expect(rerunSelection('node', [failure({})]).namePattern).toBe(String.raw`(?:b\.c)`);
    expect(rerunSelection('node', [failure({}), failure({ loadError: true, title: '' })]).namePattern).toBeUndefined();
  });

  it('escapes regex metacharacters', () => {
    expect(escapeRegExp('a.b*c')).toBe(String.raw`a\.b\*c`);
  });
});

function only(...paths: string[]): { isExecutable: (p: string) => boolean; path: string } {
  return { isExecutable: (p: string) => paths.includes(p), path: '/bin' };
}

function py(extra: Partial<Detected>): Detected {
  return detected({ runner: 'pytest', ...extra });
}

describe('resolveLauncher', () => {
  it('prefers node_modules/.bin so an abort reaches the real process', () => {
    const resolved = resolveLauncher(
      detected({ pm: 'pnpm', root: '/m/pkg' }),
      only('/m/node_modules/.bin/vitest', '/bin/pnpm'),
    );
    expect(resolved).toStrictEqual({
      kind: 'ok',
      launcher: { prefix: ['/m/node_modules/.bin/vitest'], display: ['pnpm', 'exec', 'vitest'] },
    });
  });

  it('falls back to the package manager on PATH', () => {
    const cases: Array<[Detected['pm'], string[]]> = [
      ['pnpm', ['/bin/pnpm', 'exec', 'vitest']],
      ['yarn', ['/bin/yarn', 'vitest']],
      ['bun', ['/bin/bunx', 'vitest']],
      ['npm', ['/bin/npx', '--no-install', 'vitest']],
    ];
    for (const [pm, prefix] of cases) {
      const bin = prefix[0] ?? '';
      const resolved = resolveLauncher(detected({ pm }), only(bin));
      expect(resolved.kind === 'ok' ? resolved.launcher.prefix : resolved).toStrictEqual(prefix);
    }
  });

  it('names the missing binary', () => {
    expect(resolveLauncher(detected({ pm: 'pnpm' }), only())).toStrictEqual({
      kind: 'missing',
      what: 'pnpm (and no node_modules/.bin/vitest)',
    });
  });

  it('uses .venv, then uv run, then python -m for pytest', () => {
    expect(resolveLauncher(py({}), only('/r/.venv/bin/pytest'))).toMatchObject({
      launcher: { prefix: ['/r/.venv/bin/pytest'] },
    });
    expect(resolveLauncher(py({ uv: true }), only('/bin/uv'))).toMatchObject({
      launcher: { prefix: ['/bin/uv', 'run', 'pytest'], display: ['uv', 'run', 'pytest'] },
    });
    expect(resolveLauncher(py({}), only('/bin/python3'))).toMatchObject({
      launcher: { prefix: ['/bin/python3', '-m', 'pytest'], display: ['python3', '-m', 'pytest'] },
    });
  });

  it('runs node tests with node from PATH', () => {
    expect(resolveLauncher(detected({ runner: 'node' }), only('/bin/node'))).toMatchObject({
      launcher: { prefix: ['/bin/node'] },
    });
    expect(resolveLauncher(detected({ runner: 'node' }), only())).toMatchObject({ kind: 'missing', what: 'node' });
  });
});

describe('invocation', () => {
  it('runs through env with the base variables, then the override variables', () => {
    const run = invocation({ prefix: ['/x/vitest'], display: ['pnpm', 'exec', 'vitest'] }, ['run', 'a b'], { K: 'v' });
    expect(run.command).toBe('env');
    expect(run.args).toStrictEqual(['CI=1', 'FORCE_COLOR=0', 'NO_COLOR=1', 'K=v', '/x/vitest', 'run', 'a b']);
    expect(run.display).toBe("pnpm exec vitest run 'a b'");
  });
});

describe('override', () => {
  it('expands {report} and {targets}', () => {
    expect(expandOverride(['t', '--out={report}', '{targets}', 'x{targets}'], '/r', ['a', 'b'])).toStrictEqual([
      't',
      '--out=/r',
      'a',
      'b',
      'xa b',
    ]);
  });

  it('appends the runner name flag and resolves the binary', () => {
    const input = {
      override: { runner: 'pytest', command: ['pytest', '--junitxml={report}'], cwd: undefined, env: { A: '1' } },
      cwd: '/r',
      report: '/t/r',
      selection: { targets: [], namePattern: 'k', onlyFailed: false },
    } as const;
    const resolved = overrideInvocation(input, { isExecutable: (p: string) => p === '/bin/pytest', path: '/bin' });
    expect(resolved).toMatchObject({
      kind: 'ok',
      invocation: { args: ['CI=1', 'FORCE_COLOR=0', 'NO_COLOR=1', 'A=1', '/bin/pytest', '--junitxml=/t/r', '-k', 'k'] },
    });
    expect(overrideInvocation(input, { isExecutable: () => false, path: '/bin' })).toStrictEqual({
      kind: 'missing',
      what: 'pytest',
    });
  });
});

function exec(p: string): boolean {
  return p === '/r/bin/t' || p === '/u/tool';
}

describe('resolveBinary', () => {
  it('resolves relative paths against cwd and names through PATH', () => {
    expect(resolveBinary('bin/t', '/r', undefined, exec)).toBe('/r/bin/t');
    expect(resolveBinary('tool', '/r', '/x:/u', exec)).toBe('/u/tool');
    expect(resolveBinary('nope', '/r', '/x:/u', exec)).toBeUndefined();
  });
});
