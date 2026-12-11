// Which runtimes can outline this project's files, and the scripts they run. TS/JS: the project's own node with
// `typescript` in a node_modules directory at or above the working directory. Python: `uv run python` in a uv project.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { getDataDir } from '@earendil-works/pi-coding-agent';
import { PY_OUTLINE, TS_OUTLINE } from './scripts.ts';

export type Language = 'js' | 'python';

export interface Runtimes {
  js: boolean;
  python: boolean;
}

/** File extensions by language. */
export const EXTENSIONS: Readonly<Record<Language, ReadonlyArray<string>>> = {
  js: ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'],
  python: ['.py'],
};

function onPath(name: string): boolean {
  const names =
    process.platform === 'win32'
      ? [`${name}.exe`, `${name}.cmd`, name]
      : [name];
  return (process.env.PATH ?? '')
    .split(delimiter)
    .some((dir) => dir !== '' && names.some((n) => existsSync(join(dir, n))));
}

function hasTypescript(cwd: string): boolean {
  for (let dir = cwd; ; dir = dirname(dir)) {
    if (existsSync(join(dir, 'node_modules', 'typescript', 'package.json'))) {
      return true;
    }
    if (dirname(dir) === dir) {
      return false;
    }
  }
}

export function detectRuntimes(cwd: string): Runtimes {
  return {
    js: onPath('node') && hasTypescript(cwd),
    python:
      onPath('uv') &&
      (existsSync(join(cwd, 'pyproject.toml')) ||
        existsSync(join(cwd, 'uv.lock'))),
  };
}

export function languageOf(extension: string): Language | undefined {
  return (['js', 'python'] as const).find((language) =>
    EXTENSIONS[language].includes(extension),
  );
}

/** Writes `source` to `<data dir>/extensions/tools/outline/<file>` unless the file already holds exactly it. */
function installScript(file: string, source: string): string {
  const dir = join(getDataDir(), 'extensions', 'tools', 'outline');
  const path = join(dir, file);
  mkdirSync(dir, { recursive: true });
  let current: string | undefined;
  try {
    current = readFileSync(path, 'utf8');
  } catch {
    // Not written yet.
    current = undefined;
  }
  if (current !== source) {
    writeFileSync(path, source);
  }
  return path;
}

/** The argv that runs the outline script of `language` on `files`, after installing the script. */
export function outlineCommand(
  language: Language,
  files: ReadonlyArray<string>,
): Array<string> {
  return language === 'js'
    ? ['node', installScript('outline.mjs', TS_OUTLINE), ...files]
    : [
        'uv',
        'run',
        'python',
        installScript('outline.py', PY_OUTLINE),
        ...files,
      ];
}
