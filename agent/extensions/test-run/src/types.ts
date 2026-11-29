export const RUNNERS = ['vitest', 'jest', 'node', 'pytest'] as const;
export type RunnerName = (typeof RUNNERS)[number];

export function isRunnerName(value: unknown): value is RunnerName {
  return RUNNERS.some((runner) => runner === value);
}

/** One failed test, or one test file that failed to load or collect. */
export type Failure = {
  /** Relative to the run's root, or to the working directory once the tool has mapped it. */
  readonly file: string;
  readonly line: number | undefined;
  /** `suite › test` for display. */
  readonly name: string;
  /** The test's own title; empty for a load or collection error. */
  readonly title: string;
  /** Ancestor titles and the title joined by a space, as vitest and jest match `-t`. */
  readonly fullName: string;
  readonly message: string;
  /** The first project stack frames, as `path:line:column`. */
  readonly frames: readonly string[];
  /** The file did not load or collect: no test of it ran. */
  readonly loadError: boolean;
};

export type Counts = {
  readonly failed: number;
  readonly passed: number;
  readonly skipped: number;
};

export type Parsed = Counts & { readonly failures: readonly Failure[] };

export const SUITE_SEPARATOR = ' › ';
