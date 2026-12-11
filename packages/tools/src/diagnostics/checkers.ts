import { existsSync, readFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import type { CheckerName } from '../config.ts';

export interface CheckerSpec {
  name: CheckerName;
  extensions: ReadonlyArray<string>;
  takesFiles: boolean;
  filesOnly?: true;
  loadsProjectCode?: true;
  detect(cwd: string): boolean;
  command(cwd: string, trusted: boolean): Array<string>;
}

const JS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'];
const PY = ['.py', '.pyi'];
const SHELL = ['.sh', '.bash'];

function has(cwd: string, ...files: Array<string>): boolean {
  return files.some((file) => existsSync(join(cwd, file)));
}

function localBin(cwd: string, bin: string, trusted: boolean): string {
  const local = join(cwd, 'node_modules', '.bin', bin);
  return trusted && existsSync(local) ? local : bin;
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

function python(
  cwd: string,
  trusted: boolean,
  ...argv: Array<string>
): Array<string> {
  return trusted && has(cwd, 'uv.lock') ? ['uv', 'run', ...argv] : argv;
}

export const CHECKER_SPECS: ReadonlyArray<CheckerSpec> = [
  {
    name: 'tsc',
    extensions: JS,
    takesFiles: false,
    detect: (cwd) => has(cwd, 'tsconfig.json'),
    command: (cwd, trusted) => [
      localBin(cwd, 'tsc', trusted),
      '--noEmit',
      '--pretty',
      'false',
    ],
  },
  {
    name: 'oxlint',
    extensions: JS,
    takesFiles: true,
    detect: (cwd) => has(cwd, '.oxlintrc.json', 'node_modules/.bin/oxlint'),
    command: (cwd, trusted) => [
      localBin(cwd, 'oxlint', trusted),
      '--format',
      'json',
    ],
  },
  {
    name: 'eslint',
    extensions: JS,
    takesFiles: true,
    loadsProjectCode: true,
    detect: (cwd) =>
      has(
        cwd,
        'eslint.config.js',
        'eslint.config.mjs',
        'eslint.config.cjs',
        'eslint.config.ts',
        'eslint.config.mts',
      ),
    command: (cwd, trusted) => [
      localBin(cwd, 'eslint', trusted),
      '--format',
      'json',
    ],
  },
  {
    name: 'ruff',
    extensions: PY,
    takesFiles: true,
    detect: (cwd) =>
      has(cwd, 'ruff.toml', '.ruff.toml') || pyprojectTable(cwd, 'ruff'),
    command: (cwd, trusted) =>
      python(cwd, trusted, 'ruff', 'check', '--output-format', 'json'),
  },
  {
    name: 'pyright',
    extensions: PY,
    takesFiles: true,
    detect: (cwd) =>
      has(cwd, 'pyrightconfig.json') || pyprojectTable(cwd, 'pyright'),
    command: (cwd, trusted) => python(cwd, trusted, 'pyright', '--outputjson'),
  },
  {
    name: 'ty',
    extensions: PY,
    takesFiles: true,
    detect: (cwd) => has(cwd, 'ty.toml') || pyprojectTable(cwd, 'ty'),
    command: (cwd, trusted) =>
      python(cwd, trusted, 'ty', 'check', '--output-format', 'concise'),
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
