// The built-in checkers: when each applies to a project, its command, and which target files it takes.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CheckerName } from '../config.ts';

export interface CheckerSpec {
  name: CheckerName;
  /** File extensions the checker reports on. */
  extensions: ReadonlyArray<string>;
  /** Whether target files are appended to the command; tsc checks the whole project and is filtered instead. */
  takesFiles: boolean;
  /** Whether the project is set up for this checker. */
  detect(cwd: string): boolean;
  /** The default command, as argv. */
  command(cwd: string): Array<string>;
}

const JS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'];
const PY = ['.py', '.pyi'];

function has(cwd: string, ...files: Array<string>): boolean {
  return files.some((file) => existsSync(join(cwd, file)));
}

function localBin(cwd: string, bin: string): string {
  const local = join(cwd, 'node_modules', '.bin', bin);
  return existsSync(local) ? local : bin;
}

function pyprojectTable(cwd: string, tool: string): boolean {
  try {
    return readFileSync(join(cwd, 'pyproject.toml'), 'utf8').includes(
      `[tool.${tool}`,
    );
  } catch {
    // No pyproject.toml: the checker's own config file decides.
    return false;
  }
}

/** Python tools run through uv when the project uses it, so they resolve from the project's environment. */
function python(cwd: string, ...argv: Array<string>): Array<string> {
  return has(cwd, 'uv.lock') ? ['uv', 'run', ...argv] : argv;
}

export const CHECKER_SPECS: ReadonlyArray<CheckerSpec> = [
  {
    name: 'tsc',
    extensions: JS,
    takesFiles: false,
    detect: (cwd) => has(cwd, 'tsconfig.json'),
    command: (cwd) => [localBin(cwd, 'tsc'), '--noEmit', '--pretty', 'false'],
  },
  {
    name: 'oxlint',
    extensions: JS,
    takesFiles: true,
    detect: (cwd) => has(cwd, '.oxlintrc.json', 'node_modules/.bin/oxlint'),
    command: (cwd) => [localBin(cwd, 'oxlint'), '--format', 'json'],
  },
  {
    name: 'eslint',
    extensions: JS,
    takesFiles: true,
    detect: (cwd) =>
      has(
        cwd,
        'eslint.config.js',
        'eslint.config.mjs',
        'eslint.config.cjs',
        'eslint.config.ts',
        'eslint.config.mts',
      ),
    command: (cwd) => [localBin(cwd, 'eslint'), '--format', 'json'],
  },
  {
    name: 'ruff',
    extensions: PY,
    takesFiles: true,
    detect: (cwd) =>
      has(cwd, 'ruff.toml', '.ruff.toml') || pyprojectTable(cwd, 'ruff'),
    command: (cwd) => python(cwd, 'ruff', 'check', '--output-format', 'json'),
  },
  {
    name: 'pyright',
    extensions: PY,
    takesFiles: true,
    detect: (cwd) =>
      has(cwd, 'pyrightconfig.json') || pyprojectTable(cwd, 'pyright'),
    command: (cwd) => python(cwd, 'pyright', '--outputjson'),
  },
  {
    name: 'ty',
    extensions: PY,
    takesFiles: true,
    detect: (cwd) => has(cwd, 'ty.toml') || pyprojectTable(cwd, 'ty'),
    command: (cwd) => python(cwd, 'ty', 'check', '--output-format', 'concise'),
  },
];
