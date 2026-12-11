import { existsSync, readFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import type { CheckerName } from '../config.ts';

export interface CheckerSpec {
  name: CheckerName;
  extensions: ReadonlyArray<string>;
  takesFiles: boolean;
  filesOnly?: true;
  detect(cwd: string): boolean;
  command(cwd: string): Array<string>;
}

const JS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'];
const PY = ['.py', '.pyi'];
const SHELL = ['.sh', '.bash'];

function has(cwd: string, ...files: Array<string>): boolean {
  return files.some((file) => existsSync(join(cwd, file)));
}

function localBin(cwd: string, bin: string): string {
  const local = join(cwd, 'node_modules', '.bin', bin);
  return existsSync(local) ? local : bin;
}

function onPath(bin: string): boolean {
  return (process.env.PATH ?? '')
    .split(delimiter)
    .some(
      (dir) =>
        dir !== '' &&
        (existsSync(join(dir, bin)) || existsSync(join(dir, `${bin}.exe`))),
    );
}

function pyprojectTable(cwd: string, tool: string): boolean {
  try {
    return readFileSync(join(cwd, 'pyproject.toml'), 'utf8').includes(
      `[tool.${tool}`,
    );
  } catch {
    return false;
  }
}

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
  {
    name: 'shellcheck',
    extensions: SHELL,
    takesFiles: true,
    filesOnly: true,
    detect: (cwd) => has(cwd, '.shellcheckrc') || onPath('shellcheck'),
    command: () => ['shellcheck', '--format', 'json1', '--severity', 'warning'],
  },
];
