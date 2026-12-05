import { describe, expect, it } from 'vitest';

import { detectCommands } from '../src/detect.ts';
import type { DetectFs } from '../src/detect.ts';

function fsOf(files: Record<string, string>, executables: string[] = []): DetectFs {
  return {
    exists: (path) => path in files || executables.includes(path),
    read: (path) => files[path],
  };
}

const BOTH = { includeTests: true };

describe('detectCommands', () => {
  it('finds typecheck, lint and test in package.json in that order', () => {
    const fs = fsOf({
      '/p/package.json': JSON.stringify({ scripts: { test: 'vitest', lint: 'x', typecheck: 'y' } }),
    });

    expect(detectCommands('/p', fs, BOTH)).toStrictEqual([
      { name: 'typecheck', cmd: ['npm', 'run', '-s', 'typecheck'] },
      { name: 'lint', cmd: ['npm', 'run', '-s', 'lint'] },
      { name: 'test', cmd: ['npm', 'run', '-s', 'test'] },
    ]);
  });

  it.each([
    ['npm@10.0.0', ['npm', 'run', '-s', 'lint']],
    ['pnpm@9.0.0', ['pnpm', 'run', '-s', 'lint']],
    ['yarn@4.0.0', ['yarn', 'run', 'lint']],
    ['pnpm@9.0.0; touch /tmp/unsafe', ['npm', 'run', '-s', 'lint']],
    ['other@1.0.0', ['npm', 'run', '-s', 'lint']],
  ])('selects a fixed command for packageManager %s', (packageManager, cmd) => {
    const fs = fsOf({ '/p/package.json': JSON.stringify({ packageManager, scripts: { lint: 'x' } }) });

    expect(detectCommands('/p', fs, BOTH)).toStrictEqual([{ name: 'lint', cmd }]);
  });

  it('prefers check to individual package scripts while retaining Python checks', () => {
    const fs = fsOf(
      {
        '/p/package.json': JSON.stringify({
          packageManager: 'pnpm@9.0.0',
          scripts: { check: 'all', lint: 'x', test: 'y' },
        }),
        '/p/ruff.toml': '',
      },
      ['/p/.venv/bin/ruff'],
    );

    expect(detectCommands('/p', fs, BOTH)).toStrictEqual([
      { name: 'check', cmd: ['pnpm', 'run', '-s', 'check'] },
      { name: 'ruff', cmd: ['.venv/bin/ruff', 'check', '--no-fix'] },
    ]);
    expect(detectCommands('/p', fs, { includeTests: false })).toStrictEqual([
      { name: 'lint', cmd: ['pnpm', 'run', '-s', 'lint'] },
      { name: 'ruff', cmd: ['.venv/bin/ruff', 'check', '--no-fix'] },
    ]);
  });

  it('retains the make fallback when tests are excluded and only a package check exists', () => {
    const fs = fsOf({
      '/p/package.json': JSON.stringify({ scripts: { check: 'all' } }),
      '/p/Makefile': 'check:\n\ttrue\n',
    });

    expect(detectCommands('/p', fs, { includeTests: false })).toStrictEqual([
      { name: 'check', cmd: ['make', 'check'] },
    ]);
  });

  it('skips an empty or non-string check script', () => {
    for (const check of ['', '  ', 42, 'echo Error: no test specified && exit 1']) {
      const fs = fsOf({ '/p/package.json': JSON.stringify({ scripts: { check, lint: 'x' } }) });

      expect(detectCommands('/p', fs, BOTH)).toStrictEqual([{ name: 'lint', cmd: ['npm', 'run', '-s', 'lint'] }]);
    }
  });

  it('skips the npm placeholder test script', () => {
    const scripts = { test: 'echo Error: no test specified && exit 1', lint: 'x' };
    const fs = fsOf({ '/p/package.json': JSON.stringify({ scripts }) });

    expect(detectCommands('/p', fs, BOTH).map((spec) => spec.name)).toStrictEqual(['lint']);

    const quoted = { test: 'echo "Error: no test specified" && exit 1' };
    const fsQuoted = fsOf({ '/p/package.json': JSON.stringify({ scripts: quoted }) });

    expect(detectCommands('/p', fsQuoted, BOTH)).toStrictEqual([]);
  });

  it('finds ruff and pytest with their .venv binaries', () => {
    const fs = fsOf({ '/p/ruff.toml': '', '/p/pyproject.toml': '[tool.pytest.ini_options]\n' }, [
      '/p/.venv/bin/ruff',
      '/p/.venv/bin/pytest',
    ]);

    expect(detectCommands('/p', fs, BOTH)).toStrictEqual([
      { name: 'ruff', cmd: ['.venv/bin/ruff', 'check', '--no-fix'] },
      { name: 'pytest', cmd: ['.venv/bin/pytest', '-q', '-x'] },
    ]);
  });

  it('finds pyright from pyrightconfig.json or [tool.pyright]', () => {
    const bins = ['/p/.venv/bin/pyright'];

    expect(detectCommands('/p', fsOf({ '/p/pyrightconfig.json': '{}' }, bins), BOTH)).toHaveLength(1);

    const table = fsOf({ '/p/pyproject.toml': '[tool.pyright]\n' }, bins);

    expect(detectCommands('/p', table, BOTH)).toStrictEqual([{ name: 'pyright', cmd: ['.venv/bin/pyright'] }]);
  });

  it('finds nothing for ruff when .venv/bin/ruff is missing', () => {
    expect(detectCommands('/p', fsOf({ '/p/ruff.toml': '' }), BOTH)).toStrictEqual([]);
  });

  it('falls back to a Makefile check target', () => {
    const fs = fsOf({ '/p/Makefile': 'build:\n\tcc\ncheck:\n\ttrue\n' });

    expect(detectCommands('/p', fs, BOTH)).toStrictEqual([{ name: 'check', cmd: ['make', 'check'] }]);
  });

  it('drops test entries when includeTests is false', () => {
    const fs = fsOf(
      {
        '/p/package.json': JSON.stringify({ scripts: { test: 'vitest', lint: 'x' } }),
        '/p/pytest.ini': '',
      },
      ['/p/.venv/bin/pytest'],
    );

    expect(detectCommands('/p', fs, { includeTests: false }).map((spec) => spec.name)).toStrictEqual(['lint']);
  });

  it('ignores an unparsable package.json', () => {
    expect(detectCommands('/p', fsOf({ '/p/package.json': '{' }), BOTH)).toStrictEqual([]);
  });
});
