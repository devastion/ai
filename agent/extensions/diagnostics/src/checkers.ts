import { createHash } from 'node:crypto';
import { basename, join } from 'node:path';

import type { Config, CustomChecker } from './config.ts';
import type { ParserId } from './diagnostic.ts';
import type { AcceptMarker, RootFs } from './roots.ts';

export type ArgContext = {
  readonly root: string;
  /** Queued files, relative to the root. Empty for a whole-project run. */
  readonly files: readonly string[];
  readonly tmpDir: string;
};

export type CheckerSpec = {
  readonly id: string;
  readonly builtin: boolean;
  readonly match: readonly string[];
  readonly rootMarkers: readonly string[];
  readonly accept?: AcceptMarker;
  readonly bin: string;
  readonly args: (context: ArgContext) => string[];
  readonly parser: ParserId;
  /** `project` checkers see the whole project, so they can report errors in other files. */
  readonly scope: 'files' | 'project';
  readonly timeoutMs: number;
};

/** A solution-style tsconfig (`files: []` plus `references`) checks nothing with plain `tsc -p`. */
function acceptTsconfig(path: string, fs: RootFs): boolean {
  try {
    const data: unknown = JSON.parse(fs.read(path) ?? '');
    if (typeof data === 'object' && data !== null && 'references' in data && 'files' in data) {
      return !(Array.isArray(data.files) && data.files.length === 0);
    }
  } catch {
    // tsconfig allows comments, which JSON.parse rejects. Treat it as a regular project file.
  }
  return true;
}

function acceptPyright(path: string, fs: RootFs): boolean {
  return basename(path) !== 'pyproject.toml' || (fs.read(path) ?? '').includes('[tool.pyright]');
}

const HASH_LENGTH = 16;

const BUILTIN: readonly CheckerSpec[] = [
  {
    id: 'tsc',
    builtin: true,
    match: ['**/*.{ts,tsx,mts,cts}'],
    rootMarkers: ['tsconfig.json'],
    accept: acceptTsconfig,
    bin: 'tsc',
    parser: 'tsc',
    scope: 'project',
    timeoutMs: 60_000,
    args: ({ root, tmpDir }) => {
      const tsconfig = join(root, 'tsconfig.json');
      const hash = createHash('sha1').update(tsconfig).digest('hex').slice(0, HASH_LENGTH);
      return [
        '--noEmit',
        '--pretty',
        'false',
        '--incremental',
        '--tsBuildInfoFile',
        join(tmpDir, 'pi-diagnostics', `${hash}.tsbuildinfo`),
        '-p',
        tsconfig,
      ];
    },
  },
  {
    id: 'ruff',
    builtin: true,
    match: ['**/*.py'],
    rootMarkers: ['pyproject.toml', 'ruff.toml', '.ruff.toml'],
    bin: 'ruff',
    parser: 'ruff-json',
    scope: 'files',
    timeoutMs: 15_000,
    // --force-exclude: explicit file arguments would otherwise bypass the user's excludes.
    args: ({ files }) => [
      'check',
      '--output-format',
      'json',
      '--no-fix',
      '--force-exclude',
      ...files,
    ],
  },
  {
    id: 'pyright',
    builtin: true,
    match: ['**/*.py'],
    rootMarkers: ['pyrightconfig.json', 'pyproject.toml'],
    accept: acceptPyright,
    bin: 'pyright',
    parser: 'pyright-json',
    scope: 'files',
    timeoutMs: 60_000,
    args: ({ files }) => ['--outputjson', ...files],
  },
];

function fromCustom(custom: CustomChecker): CheckerSpec {
  return {
    id: custom.id,
    builtin: false,
    match: custom.match,
    rootMarkers: custom.rootMarkers,
    bin: custom.bin,
    parser: custom.parser,
    scope: custom.scope,
    timeoutMs: custom.timeoutMs,
    args: ({ root, files }) =>
      custom.args.flatMap((arg) =>
        arg === '{files}' ? [...files] : [arg.replaceAll('{root}', root)],
      ),
  };
}

function withTimeoutOverride(spec: CheckerSpec, config: Config): CheckerSpec {
  return { ...spec, timeoutMs: config.checkers[spec.id]?.timeoutMs ?? spec.timeoutMs };
}

/** The enabled built-in checkers, with timeout overrides applied, then the custom ones. */
export function buildCheckers(config: Config): CheckerSpec[] {
  const builtin = BUILTIN.filter((spec) => config.checkers[spec.id]?.enabled ?? false).map((spec) =>
    withTimeoutOverride(spec, config),
  );
  return [...builtin, ...config.custom.map(fromCustom)];
}
