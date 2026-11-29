export type Severity = 'error' | 'warning' | 'info';

export type Diagnostic = {
  readonly checker: string;
  /** Path as the checker printed it. The runner makes it relative to the session cwd. */
  readonly file: string;
  /** 1-based. */
  readonly line: number;
  /** 1-based. */
  readonly col: number;
  readonly severity: Severity;
  readonly code: string;
  readonly message: string;
};

export const PARSER_IDS = ['tsc', 'ruff-json', 'pyright-json', 'eslint-json', 'gnu'] as const;
export type ParserId = (typeof PARSER_IDS)[number];

/** `undefined` means the output could not be parsed at all. An empty array means a clean run. */
export type ParseResult = readonly Diagnostic[] | undefined;
export type Parser = (output: string, checker: string) => ParseResult;
