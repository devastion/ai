export type TokenPattern = {
  /** Used in the placeholder: `[REDACTED:<id>]`. */
  readonly id: string;
  /** Global regex. The whole match is the secret. */
  readonly regex: RegExp;
  /** Runs before the literal values, so a secret's own text cannot break the match's anchors. */
  readonly early?: boolean;
};

/** Token formats (redact spec §3). Order matters: a match is replaced before the next regex runs. */
export const TOKEN_PATTERNS: readonly TokenPattern[] = [
  // Any body (JSON-escaped `\n`, Proc-Type/DEK-Info headers) up to END, or to the end of the text
  // when END is missing (a truncated key). No `m` flag: `$` is the end of the text.
  {
    id: 'private-key',
    early: true,
    regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/gu,
  },
  { id: 'github-token', regex: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})/gu },
  { id: 'aws-key-id', regex: /\bAKIA[0-9A-Z]{16}\b/gu },
  { id: 'slack-token', regex: /\bxox[abprs]-[A-Za-z0-9-]{10,}/gu },
  { id: 'stripe-key', regex: /\b[rs]k_live_[A-Za-z0-9]{16,}/gu },
  { id: 'google-api-key', regex: /\bAIza[0-9A-Za-z_-]{35}/gu },
  { id: 'anthropic-key', regex: /\bsk-ant-[A-Za-z0-9_-]{20,}/gu },
  { id: 'openai-key', regex: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}/gu },
  { id: 'npm-token', regex: /\bnpm_[A-Za-z0-9]{36}\b/gu },
  { id: 'jwt', regex: /\beyJ[\w-]{5,}\.[\w-]{5,}\.[\w-]{5,}/gu },
  // Only the password is the match: the lookbehind keeps `scheme://user:` (the user may be empty),
  // the lookahead `@`. Greedy, so a password with `/` ends at the last `@` before whitespace.
  {
    id: 'url-password',
    regex: /(?<=\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]*:)(?!\[REDACTED:)[^\s"'`<>]+(?=@)/gu,
  },
];

/** Replaces every token-shaped secret in `text` with `[REDACTED:<id>]`. Env values are not covered. */
export function redactTokens(text: string): string {
  let out = text;
  for (const { id, regex } of TOKEN_PATTERNS) {
    out = out.replaceAll(regex, `[REDACTED:${id}]`);
  }
  return out;
}
