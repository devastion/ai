import type { Pattern } from './patterns.ts';

export type Secret = {
  readonly value: string;
  /** Placeholder kind: `env:NAME` or `dotenv:NAME`. */
  readonly kind: string;
};

export type RedactResult = { readonly text: string; readonly counts: ReadonlyMap<string, number> };

/** The literals and regexes to apply, built once per session. */
export type Matcher = {
  readonly literals: ReadonlyMap<string, string>;
  readonly literalRegex: RegExp | undefined;
  readonly patterns: readonly Pattern[];
  readonly allow: ReadonlySet<string>;
};

const ARMOUR = /-----(?:BEGIN|END) [A-Z ]*-----/u;
const ESCAPE = /[.*+?^${}()|[\]\\]/gu;

export function placeholder(kind: string): string {
  return `[REDACTED:${kind}]`;
}

/**
 * One combined matcher for all literal values, longest first, so a secret that contains another
 * secret is replaced whole. Values in `allow` are never redacted. The first secret listed wins when
 * two share a value.
 */
export function createMatcher(
  secrets: readonly Secret[],
  patterns: readonly Pattern[],
  allow: readonly string[],
): Matcher {
  const allowed = new Set(allow);
  const literals = new Map<string, string>();
  for (const { value, kind } of secrets) {
    // A PEM armour line as a literal would destroy the anchor of the private-key pattern.
    if (value !== '' && !ARMOUR.test(value) && !allowed.has(value) && !literals.has(value)) {
      literals.set(value, kind);
    }
  }
  const values = [...literals.keys()].toSorted((a, b) => b.length - a.length);
  const literalRegex =
    values.length === 0
      ? undefined
      : new RegExp(
          values.map((value) => value.replaceAll(ESCAPE, String.raw`\$&`)).join('|'),
          'gu',
        );
  return { literals, literalRegex, patterns, allow: allowed };
}

function bump(counts: Map<string, number>, kind: string): void {
  counts.set(kind, (counts.get(kind) ?? 0) + 1);
}

function applyPatterns(
  text: string,
  matcher: Matcher,
  counts: Map<string, number>,
  early: boolean,
): string {
  let out = text;
  for (const pattern of matcher.patterns.filter((p) => (p.early === true) === early)) {
    out = out.replaceAll(pattern.regex, (match) => {
      if (matcher.allow.has(match)) {
        return match;
      }
      bump(counts, pattern.id);
      return placeholder(pattern.id);
    });
  }
  return out;
}

/** Replaces every secret in `text` with a placeholder (redact spec §4). Pure. */
export function replace(text: string, matcher: Matcher): RedactResult {
  const counts = new Map<string, number>();
  let out = applyPatterns(text, matcher, counts, true);
  if (matcher.literalRegex !== undefined) {
    out = out.replaceAll(matcher.literalRegex, (match) => {
      const kind = matcher.literals.get(match);
      if (kind === undefined) {
        return match;
      }
      bump(counts, kind);
      return placeholder(kind);
    });
  }
  out = applyPatterns(out, matcher, counts, false);
  return { text: out, counts };
}

export function mergeCounts(into: Map<string, number>, from: ReadonlyMap<string, number>): void {
  for (const [kind, n] of from) {
    into.set(kind, (into.get(kind) ?? 0) + n);
  }
}
