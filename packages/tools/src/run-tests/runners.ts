// The built-in test runners: when each applies to a project and the argv that runs the wanted tests and writes a
// machine-readable report. Model input only ever becomes argv elements, never shell text.
import { existsSync, readFileSync } from 'node:fs';
import { extname, isAbsolute, join, relative, resolve } from 'node:path';
import type { RunnerName } from '../config.ts';

export type ReportFormat = 'vitest-json' | 'junit-xml';

export interface RunnerSpec {
  name: RunnerName;
  report: ReportFormat;
  /** Whether the project is set up for this runner. */
  detect(cwd: string): boolean;
  /** The default command, as argv, before the arguments that select tests. */
  command(cwd: string): Array<string>;
}

const JS = new Set([
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
]);

function has(cwd: string, ...files: Array<string>): boolean {
  return files.some((file) => existsSync(join(cwd, file)));
}

function localBin(cwd: string, bin: string): string {
  const local = join(cwd, 'node_modules', '.bin', bin);
  return existsSync(local) ? local : bin;
}

function readText(path: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    // The file is absent or unreadable: it names no runner.
    return '';
  }
}

function packageJsonMentions(cwd: string, dependency: string): boolean {
  return readText(join(cwd, 'package.json')).includes(`"${dependency}"`);
}

function pytestConfigured(cwd: string): boolean {
  return (
    has(cwd, 'pytest.ini', 'conftest.py') ||
    readText(join(cwd, 'pyproject.toml')).includes('[tool.pytest') ||
    readText(join(cwd, 'tox.ini')).includes('[pytest]') ||
    readText(join(cwd, 'setup.cfg')).includes('[tool:pytest]')
  );
}

/** In detection order: vp wraps vitest, so it comes first. */
export const RUNNER_SPECS: ReadonlyArray<RunnerSpec> = [
  {
    name: 'vp',
    report: 'vitest-json',
    detect: (cwd) =>
      packageJsonMentions(cwd, 'vite-plus') || has(cwd, 'node_modules/.bin/vp'),
    command: (cwd) => [localBin(cwd, 'vp'), 'test'],
  },
  {
    name: 'vitest',
    report: 'vitest-json',
    detect: (cwd) =>
      packageJsonMentions(cwd, 'vitest') ||
      has(
        cwd,
        'node_modules/.bin/vitest',
        'vitest.config.ts',
        'vitest.config.mts',
        'vitest.config.js',
        'vitest.config.mjs',
      ),
    command: (cwd) => [localBin(cwd, 'vitest')],
  },
  {
    name: 'pytest',
    report: 'junit-xml',
    detect: pytestConfigured,
    command: (cwd) =>
      has(cwd, 'uv.lock') ? ['uv', 'run', 'pytest'] : ['pytest'],
  },
];

export function specOf(name: RunnerName): RunnerSpec {
  const spec = RUNNER_SPECS.find((candidate) => candidate.name === name);
  if (!spec) {
    throw new Error(`unknown runner ${name}`);
  }
  return spec;
}

/** The runner for a call: the model's choice, else the option, else one that fits the paths, else the first detected. */
export function chooseRunner(
  cwd: string,
  wanted: RunnerName | 'auto' | undefined,
  paths: ReadonlyArray<string>,
): RunnerSpec | undefined {
  if (wanted && wanted !== 'auto') {
    return specOf(wanted);
  }
  const detected = RUNNER_SPECS.filter((spec) => spec.detect(cwd));
  const python = paths.length > 0 && paths.every((p) => isPythonPath(p));
  const script = paths.length > 0 && paths.every((p) => !isPythonPath(p));
  return (
    detected.find((spec) =>
      python ? spec.name === 'pytest' : script ? spec.name !== 'pytest' : true,
    ) ?? detected[0]
  );
}

function isPythonPath(path: string): boolean {
  const file = path.split('::')[0] ?? path;
  return extname(file) === '.py';
}

export interface CommandRequest {
  cwd: string;
  /** Test files, directories or (pytest) node ids; empty: the runner's default selection. */
  paths: ReadonlyArray<string>;
  /** Test names to run, matched literally. */
  tests: ReadonlyArray<string>;
  /** The changed files vitest's `related` mode starts from when no path is given. */
  changed: ReadonlyArray<string>;
  /** Replaces the built-in command (a user option). */
  override: ReadonlyArray<string> | undefined;
  /** Where the runner writes its report. */
  reportFile: string;
}

export type CommandPlan =
  | { kind: 'run'; argv: Array<string>; description: string }
  | { kind: 'refused'; reason: string };

function escapeRegExp(text: string): string {
  return text.replaceAll(/[.*+?^${}()|[\]\\/]/g, String.raw`\$&`);
}

function relativePath(cwd: string, path: string): string {
  const file = path.startsWith('@') ? path.slice(1) : path;
  const absolute = isAbsolute(file) ? file : resolve(cwd, file);
  const relativeToCwd = relative(cwd, absolute) || '.';
  // `./-p` would otherwise reach the runner as the option `-p` (see optionLike).
  return relativeToCwd.startsWith('-') ? `./${relativeToCwd}` : relativeToCwd;
}

/** A leading "-" would make the runner read the value as an option (`-p <plugin>` loads code). */
function optionLike(values: ReadonlyArray<string>): string | undefined {
  return values.find((value) => value.startsWith('-'));
}

export function buildCommand(
  spec: RunnerSpec,
  request: CommandRequest,
): CommandPlan {
  const { cwd, tests, changed, reportFile } = request;
  const base = [...(request.override ?? spec.command(cwd))];
  const bad = optionLike([...request.paths, ...tests]);
  if (bad !== undefined) {
    return {
      kind: 'refused',
      reason: `"${bad}" starts with "-": pass test files, directories and names, not runner options`,
    };
  }
  if (spec.report === 'junit-xml') {
    const paths = request.paths.map((p) => {
      const [file = p, ...id] = p.split('::');
      return [relativePath(cwd, file), ...id].join('::');
    });
    if (paths.length === 0 && tests.length === 0) {
      return {
        kind: 'refused',
        reason:
          'pytest has no cheap default selection, so a call without arguments would run the whole suite: pass paths (test files, directories or node ids such as tests/test_a.py::test_b) or tests (names)',
      };
    }
    return {
      kind: 'run',
      argv: [
        ...base,
        '-q',
        `--junitxml=${reportFile}`,
        ...(tests.length > 0 ? [`-k${tests.join(' or ')}`] : []),
        ...paths,
      ],
      description:
        paths.length > 0
          ? `${spec.name} on ${paths.join(', ')}`
          : `${spec.name} -k ${tests.join(' or ')}`,
    };
  }
  const report = [
    '--includeTaskLocation',
    '--reporter=json',
    `--outputFile=${reportFile}`,
    ...(tests.length > 0
      ? [`--testNamePattern=${tests.map(escapeRegExp).join('|')}`]
      : []),
  ];
  if (request.paths.length > 0) {
    const paths = request.paths.map((p) => relativePath(cwd, p));
    return {
      kind: 'run',
      argv: [...base, 'run', ...report, ...paths],
      description: `${spec.name} run on ${paths.join(', ')}`,
    };
  }
  const sources = changed
    .filter((file) => JS.has(extname(file)))
    .map((file) => relativePath(cwd, file));
  if (sources.length === 0) {
    return {
      kind: 'refused',
      reason:
        'no changed JS/TS files to find related tests for (nothing was changed by write/edit in this session and git reports no changed JS/TS files): pass paths to run specific test files',
    };
  }
  return {
    kind: 'run',
    argv: [
      ...base,
      'related',
      '--run',
      '--passWithNoTests',
      ...report,
      ...sources,
    ],
    description: `${spec.name} related to ${sources.length} changed file${sources.length === 1 ? '' : 's'}`,
  };
}
