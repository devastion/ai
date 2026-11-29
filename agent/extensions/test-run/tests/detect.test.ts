/* oxlint-disable vitest/prefer-to-be-truthy, vitest/prefer-to-be-falsy, vitest/prefer-to-be -- booleans are asserted strictly with toStrictEqual, per AGENTS.md */
import { describe, expect, it } from 'vitest';

import { detectRunner, groupTargets } from '../src/detect.ts';
import type { DetectFs, Detected } from '../src/detect.ts';
import { globToRegExp, matchesGlob, nodeTestGlobs } from '../src/glob.ts';

function fsOf(files: Record<string, string>, dirs: string[] = []): DetectFs {
  const known = new Set(dirs);
  return {
    exists: (path) => path in files || known.has(path) || Object.keys(files).some((f) => f.startsWith(`${path}/`)),
    read: (path) => files[path],
    isDirectory: (path) => known.has(path) || Object.keys(files).some((f) => f.startsWith(`${path}/`)),
  };
}

function pkg(value: unknown): string {
  return JSON.stringify(value);
}

function found(dir: string, files: Record<string, string>, targets: string[] = []): Detected | undefined {
  const detection = detectRunner(dir, targets, fsOf(files));
  return detection.kind === 'found' ? detection.detected : undefined;
}

describe('detectRunner', () => {
  const cases: Array<{
    name: string;
    files: Record<string, string>;
    dir: string;
    runner: string | undefined;
    pm?: string;
  }> = [
    {
      name: 'vitest by config file',
      files: { '/r/.git/x': '', '/r/vitest.config.ts': '', '/r/package.json': pkg({}) },
      dir: '/r',
      runner: 'vitest',
      pm: 'npm',
    },
    {
      name: 'vitest by dependency',
      files: { '/r/.git/x': '', '/r/package.json': pkg({ devDependencies: { vitest: '1' } }), '/r/pnpm-lock.yaml': '' },
      dir: '/r',
      runner: 'vitest',
      pm: 'pnpm',
    },
    {
      name: 'jest by config file',
      files: { '/r/.git/x': '', '/r/jest.config.js': '', '/r/yarn.lock': '' },
      dir: '/r',
      runner: 'jest',
      pm: 'yarn',
    },
    {
      name: 'jest by package.json key',
      files: { '/r/.git/x': '', '/r/package.json': pkg({ jest: {} }), '/r/bun.lockb': '' },
      dir: '/r',
      runner: 'jest',
      pm: 'bun',
    },
    {
      name: 'jest by dependency',
      files: { '/r/.git/x': '', '/r/package.json': pkg({ dependencies: { jest: '1' } }) },
      dir: '/r',
      runner: 'jest',
    },
    {
      name: 'node:test by script',
      files: { '/r/.git/x': '', '/r/package.json': pkg({ scripts: { test: 'node --test' } }) },
      dir: '/r',
      runner: 'node',
    },
    {
      name: 'pytest by pyproject table',
      files: { '/r/.git/x': '', '/r/pyproject.toml': '[tool.pytest.ini_options]\naddopts = "-q"' },
      dir: '/r',
      runner: 'pytest',
    },
    { name: 'pytest by pytest.ini', files: { '/r/.git/x': '', '/r/pytest.ini': '' }, dir: '/r', runner: 'pytest' },
    {
      name: 'pytest by conftest',
      files: { '/r/.git/x': '', '/r/tests/conftest.py': '', '/r/conftest.py': '' },
      dir: '/r',
      runner: 'pytest',
    },
    {
      name: 'pytest by dependency',
      files: { '/r/.git/x': '', '/r/pyproject.toml': '[project]\ndependencies = ["pytest>=8"]' },
      dir: '/r',
      runner: 'pytest',
    },
    {
      name: 'no runner',
      files: { '/r/.git/x': '', '/r/package.json': pkg({ scripts: { test: 'echo hi' } }) },
      dir: '/r',
      runner: undefined,
    },
    {
      name: 'config beats a dependency of another runner',
      files: { '/r/.git/x': '', '/r/vitest.config.ts': '', '/r/package.json': pkg({ devDependencies: { jest: '1' } }) },
      dir: '/r',
      runner: 'vitest',
    },
  ];

  it.each(cases)('$name', ({ files, dir, runner, pm }) => {
    const detected = found(dir, files);
    expect(detected?.runner).toBe(runner);
    expect(detected?.pm).toBe(pm ?? detected?.pm);
  });

  it('climbs from a package in a monorepo and finds the lockfile above the root', () => {
    const files = {
      '/m/.git/x': '',
      '/m/pnpm-lock.yaml': '',
      '/m/packages/a/vitest.config.ts': '',
      '/m/packages/a/src/a.test.ts': '',
    };
    const detected = found('/m/packages/a/src', files);
    expect(detected).toMatchObject({ runner: 'vitest', root: '/m/packages/a', pm: 'pnpm' });
  });

  it('stops at the nearest .git directory', () => {
    const files = { '/outer/vitest.config.ts': '', '/outer/inner/.git/x': '' };
    expect(found('/outer/inner', files)).toBeUndefined();
  });

  it('uses uv for python when uv.lock exists', () => {
    const files = { '/r/.git/x': '', '/r/pytest.ini': '', '/r/uv.lock': '' };
    expect(found('/r', files)?.uv).toStrictEqual(true);
    expect(found('/r', { '/r/.git/x': '', '/r/pytest.ini': '' })?.uv).toStrictEqual(false);
  });

  it('prefers the node --test script for targets its globs select, otherwise vitest', () => {
    const files = {
      '/r/.git/x': '',
      '/r/vitest.config.ts': '',
      '/r/package.json': pkg({ scripts: { test: 'node --test "test/**/*.test.js"' } }),
    };
    expect(found('/r', files, ['/r/test/a.test.js'])?.runner).toBe('node');
    expect(found('/r', files, ['/r/src/b.test.ts'])?.runner).toBe('vitest');
    expect(found('/r', files)?.runner).toBe('vitest');
  });
});

describe('nodeTestGlobs', () => {
  const cases: Array<[string, string[] | undefined]> = [
    ['node --test', []],
    ['node --test "test/**/*.test.js"', ['test/**/*.test.js']],
    ["node --test 'a/*.js' b/*.js && echo done", ['a/*.js', 'b/*.js']],
    ['node --test src/*.test.js; tsc', ['src/*.test.js']],
    ['node --test src/*.js | tee out', ['src/*.js']],
    ['node --test --test-reporter spec --test-name-pattern=x a.js', ['a.js']],
    ['vitest run', undefined],
    ['tsc && node --test t/', ['t/']],
  ];

  it.each(cases)('%s', (script, globs) => {
    expect(nodeTestGlobs(script)).toStrictEqual(globs);
  });
});

describe('globs', () => {
  it('matches ** across directories, *, ? and braces', () => {
    expect(globToRegExp('test/**/*.test.js').test('test/a/b/c.test.js')).toStrictEqual(true);
    expect(globToRegExp('test/**/*.test.js').test('test/c.test.js')).toStrictEqual(true);
    expect(globToRegExp('src/*.{js,ts}').test('src/a.ts')).toStrictEqual(true);
    expect(globToRegExp('src/*.js').test('src/a/b.js')).toStrictEqual(false);
  });

  it('matches a directory target around the glob and a glob directory around the target', () => {
    expect(matchesGlob('test', 'test/**/*.js')).toStrictEqual(true);
    expect(matchesGlob('test/a.js', 'test')).toStrictEqual(true);
    expect(matchesGlob('src/a.js', 'test/**')).toStrictEqual(false);
  });
});

describe('groupTargets', () => {
  it('runs targets of different roots as separate groups', () => {
    const files = {
      '/m/.git/x': '',
      '/m/a/vitest.config.ts': '',
      '/m/a/x.test.ts': '',
      '/m/b/pytest.ini': '',
      '/m/b/test_y.py': '',
    };
    const groups = groupTargets('/m', ['a/x.test.ts', 'b/test_y.py::test_one'], fsOf(files));
    expect(groups.map((g) => (g.detection.kind === 'found' ? g.detection.detected.runner : 'none'))).toStrictEqual([
      'vitest',
      'pytest',
    ]);
    expect(groups[1]?.targets).toStrictEqual(['/m/b/test_y.py::test_one']);
  });

  it('merges targets that share a root and runner', () => {
    const files = { '/m/.git/x': '', '/m/vitest.config.ts': '', '/m/a/x.test.ts': '', '/m/b/y.test.ts': '' };
    const groups = groupTargets('/m', ['a/x.test.ts', 'b/y.test.ts'], fsOf(files));
    expect(groups).toHaveLength(1);
    expect(groups[0]?.targets).toHaveLength(2);
  });

  it('reports a directory without a runner', () => {
    const groups = groupTargets('/r', [], fsOf({ '/r/.git/x': '' }));
    expect(groups[0]?.detection).toStrictEqual({ kind: 'none', dir: '/r' });
  });
});
