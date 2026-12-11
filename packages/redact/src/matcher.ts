import {
  BUILTIN_SECRETS,
  compilePatterns,
  createRedact,
  envSecrets,
} from './secrets.ts';
import type { CustomPattern, Redact } from './secrets.ts';

export type { Redact } from './secrets.ts';

export const MATCHER_EVENT = 'redact:matcher';

export interface MatcherPayload {
  redact: Redact;
}

type Env = Readonly<Record<string, string | undefined>>;

export function defaultRedact(env: Env): Redact {
  return createRedact([...envSecrets(env), ...BUILTIN_SECRETS]);
}

export function configuredRedact(
  patterns: ReadonlyArray<CustomPattern>,
  env: Env,
) {
  const { secrets, invalid } = compilePatterns(patterns);
  return {
    redact: createRedact([...envSecrets(env), ...BUILTIN_SECRETS, ...secrets]),
    invalid,
  };
}
