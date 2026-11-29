import type { Failure, RunnerName } from './types.ts';

/** Variables every run gets; the override's `env` is applied after them and wins. */
export const BASE_ENV: readonly string[] = ['CI=1', 'FORCE_COLOR=0', 'NO_COLOR=1'];

export type ReportKind = 'json' | 'xml';

export function reportKind(runner: RunnerName): ReportKind {
  return runner === 'vitest' || runner === 'jest' ? 'json' : 'xml';
}

export type Selection = {
  readonly targets: readonly string[];
  /** Regex for vitest, jest and node; expression for pytest. */
  readonly namePattern: string | undefined;
  /** Re-run what failed last time through the runner's own cache (jest, pytest). */
  readonly onlyFailed: boolean;
};

export function escapeRegExp(text: string): string {
  return text.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);
}

function unique(items: readonly string[]): string[] {
  return [...new Set(items)];
}

/**
 * What to run to repeat the failures of the last run. jest and pytest use their own failure cache;
 * vitest and node get the failing files and an alternation of the failing test names (a load error
 * has no name, so its file alone is run). Names match as substrings, so a test whose name contains
 * another failing name can run too.
 */
export function rerunSelection(runner: RunnerName, failures: readonly Failure[]): Selection {
  if (runner === 'jest' || runner === 'pytest') {
    return { targets: [], namePattern: undefined, onlyFailed: true };
  }
  const names = failures
    .filter((failure) => !failure.loadError)
    .map((failure) => escapeRegExp(runner === 'node' ? failure.title : failure.fullName));
  const hasLoadError = failures.some((failure) => failure.loadError);
  return {
    targets: unique(failures.map((failure) => failure.file)),
    namePattern: names.length === 0 || hasLoadError ? undefined : `(?:${unique(names).join('|')})`,
    onlyFailed: false,
  };
}

export function nameArgs(runner: RunnerName, pattern: string | undefined): string[] {
  if (pattern === undefined) {
    return [];
  }
  switch (runner) {
    case 'vitest':
    case 'jest': {
      // A pattern that starts with `-` would be read as a flag after a bare `-t`.
      return pattern.startsWith('-') ? [`--testNamePattern=${pattern}`] : ['-t', pattern];
    }
    case 'node': {
      return [`--test-name-pattern=${pattern}`];
    }
    case 'pytest': {
      return ['-k', pattern];
    }
    default: {
      return runner satisfies never;
    }
  }
}

/** The runner's own flag for re-running what failed last time; jest and pytest only. */
export function onlyFailedArgs(runner: RunnerName, onlyFailed: boolean): string[] {
  if (!onlyFailed) {
    return [];
  }
  const flags: Readonly<Partial<Record<RunnerName, string>>> = {
    jest: '--onlyFailures',
    pytest: '--lf',
  };
  const flag = flags[runner];
  return flag === undefined ? [] : [flag];
}

export type ArgsInput = Selection & {
  readonly runner: RunnerName;
  readonly report: string;
  readonly nodeGlobs: readonly string[];
};

/** The runner's arguments, without the launcher. `report` is where it must write its report. */
export function runnerArgs(input: ArgsInput): string[] {
  const { runner, report, targets, onlyFailed } = input;
  const name = nameArgs(runner, input.namePattern);
  switch (runner) {
    case 'vitest': {
      return [
        'run',
        '--reporter=json',
        `--outputFile=${report}`,
        '--includeTaskLocation',
        ...name,
        ...targets,
      ];
    }
    case 'jest': {
      return [
        '--ci',
        '--json',
        `--outputFile=${report}`,
        '--testLocationInResults',
        ...onlyFailedArgs(runner, onlyFailed),
        ...name,
        ...targets,
      ];
    }
    case 'node': {
      return [
        '--test',
        '--test-reporter=junit',
        `--test-reporter-destination=${report}`,
        ...name,
        ...(targets.length > 0 ? targets : input.nodeGlobs),
      ];
    }
    case 'pytest': {
      return [
        `--junitxml=${report}`,
        '-o',
        'junit_family=xunit1',
        '-q',
        ...onlyFailedArgs(runner, onlyFailed),
        ...name,
        ...targets,
      ];
    }
    default: {
      return runner satisfies never;
    }
  }
}
