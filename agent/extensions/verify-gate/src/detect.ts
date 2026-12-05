import { join } from 'node:path';

import { isRecord } from '@devastion/pi-lib';

import type { CommandSpec } from './config.ts';

export type DetectFs = {
  readonly exists: (path: string) => boolean;
  readonly read: (path: string) => string | undefined;
};

const NPM_PLACEHOLDER = /^echo\s+["']?Error: no test specified["']?\s*&&\s*exit 1$/u;
const MAKE_CHECK = /^check:/mu;

type PythonCheck = {
  readonly name: string;
  /** Config files that opt the project in. */
  readonly files: readonly string[];
  /** The `pyproject.toml` table that opts the project in. */
  readonly table: RegExp;
  readonly cmd: readonly string[];
};

const PYTHON_CHECKS: readonly PythonCheck[] = [
  {
    name: 'pyright',
    files: ['pyrightconfig.json'],
    table: /^\[tool\.pyright\]/mu,
    cmd: ['.venv/bin/pyright'],
  },
  {
    name: 'ruff',
    files: ['ruff.toml', '.ruff.toml'],
    table: /^\[tool\.ruff[\].]/mu,
    cmd: ['.venv/bin/ruff', 'check', '--no-fix'],
  },
  {
    name: 'pytest',
    files: ['pytest.ini'],
    table: /^\[tool\.pytest/mu,
    cmd: ['.venv/bin/pytest', '-q', '-x'],
  },
];

function packageJson(cwd: string, fs: DetectFs): Record<string, unknown> {
  const text = fs.read(join(cwd, 'package.json'));
  if (text === undefined) {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return {};
  }
  return isRecord(parsed) ? parsed : {};
}

function npmCommands(cwd: string, fs: DetectFs, includeTests: boolean): CommandSpec[] {
  const pkg = packageJson(cwd, fs);
  const scripts = isRecord(pkg['scripts']) ? pkg['scripts'] : {};
  const manager = typeof pkg['packageManager'] === 'string' ? pkg['packageManager'] : '';
  let executable = 'npm';
  if (/^pnpm(?:@[^\s]+)?$/u.test(manager)) {
    executable = 'pnpm';
  } else if (/^yarn(?:@[^\s]+)?$/u.test(manager)) {
    executable = 'yarn';
  }
  const names =
    includeTests &&
    typeof scripts['check'] === 'string' &&
    scripts['check'].trim() !== '' &&
    !NPM_PLACEHOLDER.test(scripts['check'].trim())
      ? ['check']
      : ['typecheck', 'lint', 'test'];
  return names
    .filter((name) => {
      const script = scripts[name];
      return typeof script === 'string' && !NPM_PLACEHOLDER.test(script.trim());
    })
    .map((name) => ({
      name,
      cmd: executable === 'yarn' ? [executable, 'run', name] : [executable, 'run', '-s', name],
    }));
}

function pythonCommands(cwd: string, fs: DetectFs): CommandSpec[] {
  const pyproject = fs.read(join(cwd, 'pyproject.toml')) ?? '';
  return PYTHON_CHECKS.filter(
    (check) =>
      (check.files.some((file) => fs.exists(join(cwd, file))) || check.table.test(pyproject)) &&
      fs.exists(join(cwd, '.venv', 'bin', check.name)),
  ).map((check) => ({ name: check.name, cmd: check.cmd }));
}

/**
 * Finds the project's own checks in `cwd` only. Nothing is spawned: the result comes from files.
 * A Makefile `check` target is the last resort.
 */
export function detectCommands(
  cwd: string,
  fs: DetectFs,
  options: { readonly includeTests: boolean },
): CommandSpec[] {
  const found = [...npmCommands(cwd, fs, options.includeTests), ...pythonCommands(cwd, fs)].filter(
    (spec) => options.includeTests || (spec.name !== 'test' && spec.name !== 'pytest'),
  );
  if (found.length > 0) {
    return found;
  }
  const makefile = fs.read(join(cwd, 'Makefile'));
  return makefile !== undefined && MAKE_CHECK.test(makefile)
    ? [{ name: 'check', cmd: ['make', 'check'] }]
    : [];
}
