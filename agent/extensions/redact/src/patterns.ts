import { TOKEN_PATTERNS } from '@devastion/pi-lib';
import type { TokenPattern } from '@devastion/pi-lib';

/** `id` goes into the placeholder `[REDACTED:<id>]`; the whole `regex` match is the secret. */
export type Pattern = TokenPattern;

/** The token formats live in `@devastion/pi-lib`, shared with the `process` extension. */
export const PATTERNS: readonly Pattern[] = TOKEN_PATTERNS;
