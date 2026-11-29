import { dirname, isAbsolute, join, relative, resolve } from 'node:path';

import { isRecord } from '@devastion/pi-lib';

import { matchesGlob, nodeTestGlobs } from './glob.ts';
import type { RunnerName } from './types.ts';

export type DetectFs = {
  readonly exists: (path: string) => boolean;
  readonly read: (path: string) => string | undefined;
  readonly isDirectory: (path: string) => boolean;
};

export type PackageManager = 'pnpm' | 'yarn' | 'bun' | 'npm';

export type Detected = {
  readonly runner: RunnerName;
  readonly root: string;
  readonly pm: PackageManager;
  /** `uv.lock` exists: pytest runs through `uv run`. */
  readonly uv: boolean;
  /** The globs of the `node --test` script, relative to `root`; empty for other runners. */
  readonly nodeGlobs: readonly string[];
};

export type Detection =
  | { readonly kind: 'found'; readonly detected: Detected }
  | { readonly kind: 'none'; readonly dir: string };

const CONFIG_EXTENSIONS = ['ts', 'js', 'mjs', 'mts', 'cjs', 'cts', 'json'];
type Candidates = {
  readonly vitestConfig: boolean;
  readonly jestConfig: boolean;
  readonly pytestConfig: boolean;
  readonly vitestDep: boolean;
  readonly jestDep: boolean;
  readonly pytestDep: boolean;
  /** Globs of a `node --test` test script; `undefined` when there is none. */
  readonly nodeGlobs: readonly string[] | undefined;
};

function readJson(fs: DetectFs, path: string): Record<string, unknown> {
  const text = fs.read(path);
  if (text === undefined) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(text);
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function hasConfig(fs: DetectFs, dir: string, name: string): boolean {
  return CONFIG_EXTENSIONS.some((ext) => fs.exists(join(dir, `${name}.config.${ext}`)));
}

function pythonDep(fs: DetectFs, dir: string): boolean {
  const pyproject = fs.read(join(dir, 'pyproject.toml')) ?? '';
  const requirements = ['requirements.txt', 'requirements-dev.txt', 'requirements-test.txt']
    .map((file) => fs.read(join(dir, file)) ?? '')
    .join('\n');
  return /["']pytest(?![\w-])/u.test(pyproject) || /^pytest(?![\w-])/mu.test(requirements);
}

function inspect(fs: DetectFs, dir: string): Candidates {
  const pkg = readJson(fs, join(dir, 'package.json'));
  const deps = new Set(
    ['dependencies', 'devDependencies', 'peerDependencies'].flatMap((key) => {
      const group = pkg[key];
      return isRecord(group) ? Object.keys(group) : [];
    }),
  );
  const scripts = isRecord(pkg['scripts']) ? pkg['scripts'] : {};
  const { test } = scripts;
  const pyproject = fs.read(join(dir, 'pyproject.toml')) ?? '';
  return {
    vitestConfig: hasConfig(fs, dir, 'vitest'),
    jestConfig: hasConfig(fs, dir, 'jest') || 'jest' in pkg,
    pytestConfig:
      /^\[tool\.pytest\.ini_options\]/mu.test(pyproject) ||
      fs.exists(join(dir, 'pytest.ini')) ||
      fs.exists(join(dir, 'conftest.py')),
    vitestDep: deps.has('vitest'),
    jestDep: deps.has('jest'),
    pytestDep: pythonDep(fs, dir),
    nodeGlobs: typeof test === 'string' ? nodeTestGlobs(test) : undefined,
  };
}

/**
 * Picks the runner of one directory. Order: a runner's own config file; the `node --test` script;
 * a dependency. When the script and a JS runner both exist, the script wins for targets that its
 * globs select.
 */
export function pickRunner(
  candidates: Candidates,
  targets: readonly string[],
): RunnerName | undefined {
  const { nodeGlobs } = candidates;
  const jsRunner =
    candidates.vitestConfig || candidates.jestConfig || candidates.vitestDep || candidates.jestDep;
  const targetedByScript =
    nodeGlobs !== undefined &&
    targets.length > 0 &&
    targets.every((target) =>
      nodeGlobs.length === 0 ? true : nodeGlobs.some((glob) => matchesGlob(target, glob)),
    );
  if (targetedByScript && jsRunner) {
    return 'node';
  }
  const ordered: ReadonlyArray<readonly [boolean, RunnerName]> = [
    [candidates.vitestConfig, 'vitest'],
    [candidates.jestConfig, 'jest'],
    [candidates.pytestConfig, 'pytest'],
    [nodeGlobs !== undefined, 'node'],
    [candidates.vitestDep, 'vitest'],
    [candidates.jestDep, 'jest'],
    [candidates.pytestDep, 'pytest'],
  ];
  return ordered.find(([present]) => present)?.[1];
}

/** `dir` and its parents up to the nearest directory with `.git`, or up to `/` when there is none. */
export function searchDirs(dir: string, fs: DetectFs): string[] {
  const dirs: string[] = [];
  for (let current = dir; ; current = dirname(current)) {
    dirs.push(current);
    if (fs.exists(join(current, '.git')) || dirname(current) === current) {
      return dirs;
    }
  }
}

function packageManagerOf(dirs: readonly string[], fs: DetectFs): PackageManager {
  const locks: ReadonlyArray<readonly [string[], PackageManager]> = [
    [['pnpm-lock.yaml'], 'pnpm'],
    [['yarn.lock'], 'yarn'],
    [['bun.lock', 'bun.lockb'], 'bun'],
  ];
  for (const dir of dirs) {
    const found = locks.find(([names]) => names.some((name) => fs.exists(join(dir, name))));
    if (found !== undefined) {
      return found[1];
    }
  }
  return 'npm';
}

/**
 * Finds the runner for `dir`, searching upward. `targets` are absolute paths used to choose
 * between a `node --test` script and another runner. Lockfiles are searched above the root too.
 */
export function detectRunner(dir: string, targets: readonly string[], fs: DetectFs): Detection {
  const dirs = searchDirs(dir, fs);
  for (const [index, level] of dirs.entries()) {
    const candidates = inspect(fs, level);
    const runner = pickRunner(
      candidates,
      targets.map((target) => relative(level, target)),
    );
    if (runner !== undefined) {
      const above = dirs.slice(index);
      return {
        kind: 'found',
        detected: {
          runner,
          root: level,
          pm: packageManagerOf(above, fs),
          uv: above.some((candidate) => fs.exists(join(candidate, 'uv.lock'))),
          nodeGlobs: runner === 'node' ? (candidates.nodeGlobs ?? []) : [],
        },
      };
    }
  }
  return { kind: 'none', dir };
}

/** The directory a target belongs to: itself when it is a directory, else its parent. */
export function targetDir(target: string, fs: DetectFs): string {
  const [path = target] = target.split('::');
  return fs.isDirectory(path) ? path : dirname(path);
}

export type Group = {
  readonly detection: Detection;
  /** Absolute paths, as the model gave them (resolved against the working directory). */
  readonly targets: readonly string[];
};

/** Resolves targets against `cwd`, groups them by the root that detection finds, and detects each. */
export function groupTargets(cwd: string, targets: readonly string[], fs: DetectFs): Group[] {
  if (targets.length === 0) {
    return [{ detection: detectRunner(cwd, [], fs), targets: [] }];
  }
  const absolute = targets.map((target) => (isAbsolute(target) ? target : resolve(cwd, target)));
  const byDir = new Map<string, string[]>();
  for (const target of absolute) {
    const dir = targetDir(target, fs);
    byDir.set(dir, [...(byDir.get(dir) ?? []), target]);
  }
  const groups = new Map<string, { detection: Detection; targets: string[] }>();
  for (const [dir, members] of byDir) {
    const detection = detectRunner(dir, members, fs);
    const key =
      detection.kind === 'found'
        ? `${detection.detected.runner}:${detection.detected.root}`
        : `none:${dir}`;
    const existing = groups.get(key);
    if (existing === undefined) {
      groups.set(key, { detection, targets: [...members] });
    } else {
      existing.targets.push(...members);
    }
  }
  return [...groups.values()];
}
