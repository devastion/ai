export interface Secret {
  kind: string;
  pattern: RegExp;
}

export type Redact = (text: string) => string;

export interface CustomPattern {
  kind: string;
  pattern: string;
}

export const MARKER_PATTERN = /\[REDACTED:[\w .:-]+\]/;

export function marker(kind: string): string {
  return `[REDACTED:${kind}]`;
}

export const BUILTIN_SECRETS: ReadonlyArray<Secret> = [
  {
    kind: 'private key',
    pattern:
      /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----[\s\S]*?(?:-----END (?:[A-Z0-9]+ )*PRIVATE KEY-----|$)/dg,
  },
  {
    kind: 'AWS access key',
    pattern: /(?<!\w)A(?:KIA|SIA)[A-Z0-9]{16}(?!\w)/dg,
  },
  { kind: 'GitHub token', pattern: /(?<!\w)gh[pousr]_[A-Za-z0-9]{36,}/dg },
  { kind: 'GitHub token', pattern: /(?<!\w)github_pat_[A-Za-z0-9_]{20,}/dg },
  { kind: 'GitLab token', pattern: /(?<!\w)glpat-[A-Za-z0-9_-]{20,}/dg },
  { kind: 'API key', pattern: /(?<!\w)sk-[A-Za-z0-9._-]{20,}/dg },
  {
    kind: 'Stripe key',
    pattern: /(?<!\w)(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{20,}/dg,
  },
  { kind: 'Stripe webhook secret', pattern: /(?<!\w)whsec_[A-Za-z0-9]{20,}/dg },
  { kind: 'Slack token', pattern: /(?<!\w)xox[abprs]-[A-Za-z0-9-]{20,}/dg },
  {
    kind: 'Google API key',
    pattern: /(?<!\w)AIza[A-Za-z0-9_-]{35}(?![\w-])/dg,
  },
  { kind: 'npm token', pattern: /(?<!\w)npm_[A-Za-z0-9]{36,}/dg },
  {
    kind: 'SendGrid key',
    pattern: /(?<!\w)SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{32,}/dg,
  },
  { kind: 'Hugging Face token', pattern: /(?<!\w)hf_[A-Za-z0-9]{30,}/dg },
  { kind: 'Groq key', pattern: /(?<!\w)gsk_[A-Za-z0-9]{20,}/dg },
  { kind: 'xAI key', pattern: /(?<!\w)xai-[A-Za-z0-9_-]{20,}/dg },
  {
    kind: 'DigitalOcean token',
    pattern: /(?<!\w)do[opr]_v1_[a-f0-9]{64}(?![a-f0-9])/dg,
  },
  { kind: 'Supabase token', pattern: /(?<!\w)sbp_[a-f0-9]{40}(?![a-f0-9])/dg },
  {
    kind: 'JWT',
    pattern:
      /(?<![\w.-])eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(?![\w.-])/dg,
  },
  {
    kind: 'bearer token',
    pattern: /\bBearer[ \t]+(?<secret>[A-Za-z0-9._~+/-]{20,}=*)/dgi,
  },
  {
    kind: 'password',
    pattern:
      /(?<![A-Za-z0-9+.-])[a-z][a-z0-9+.-]*:\/\/[^:\s/?#@]*:(?<secret>[^@\s/?#]+)@/dgi,
  },
];

const SECRET_NAME = /(?:_KEY|_TOKEN|_SECRET)$|PASSWORD/i;
const MIN_VALUE_LENGTH = 8;

function escapeRegExp(text: string): string {
  return text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

export function envSecrets(
  env: Readonly<Record<string, string | undefined>>,
): Array<Secret> {
  return Object.entries(env)
    .filter(
      (entry): entry is [string, string] =>
        SECRET_NAME.test(entry[0]) &&
        (entry[1]?.length ?? 0) >= MIN_VALUE_LENGTH,
    )
    .sort(([, a], [, b]) => b.length - a.length)
    .map(([key, value]) => ({
      kind: `env ${key}`,
      pattern: new RegExp(escapeRegExp(value), 'dg'),
    }));
}

export interface CompiledPatterns {
  secrets: Array<Secret>;
  invalid: Array<string>;
}

export function compilePatterns(
  patterns: ReadonlyArray<CustomPattern>,
): CompiledPatterns {
  const secrets: Array<Secret> = [];
  const invalid: Array<string> = [];
  for (const { kind, pattern } of patterns) {
    try {
      secrets.push({ kind, pattern: new RegExp(pattern, 'dg') });
    } catch {
      invalid.push(pattern);
    }
  }
  return { secrets, invalid };
}

function replaceMatches(text: string, { kind, pattern }: Secret): string {
  let out = '';
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const [start, end] = match.indices?.groups?.secret ?? [
      match.index,
      match.index + match[0].length,
    ];
    if (end > start && start >= last) {
      out += text.slice(last, start) + marker(kind);
      last = end;
    }
  }
  return last === 0 ? text : out + text.slice(last);
}

export function createRedact(secrets: ReadonlyArray<Secret>): Redact {
  return (text) =>
    secrets.reduce((current, secret) => replaceMatches(current, secret), text);
}
