import { DEFAULT_CONFIG } from './config.ts';
import type { Config } from './config.ts';
import { PATTERNS } from './patterns.ts';
import { createMatcher } from './redact.ts';
import type { Matcher } from './redact.ts';
import type { SourceCounts } from './sources.ts';

export type State = {
  config: Config;
  matcher: Matcher;
  sources: SourceCounts;
  /** Redactions this session by kind. Never values. */
  counts: Map<string, number>;
  /** Counts already written with `appendEntry`. */
  reported: Map<string, number>;
};

export function createState(): State {
  return {
    config: DEFAULT_CONFIG,
    matcher: createMatcher([], PATTERNS, []),
    sources: { env: 0, dotenv: 0 },
    counts: new Map(),
    reported: new Map(),
  };
}
