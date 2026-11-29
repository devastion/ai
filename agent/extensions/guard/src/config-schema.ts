import { DEFAULT_RULES } from './rules.ts';
import type { Action, Rule, RuleKind } from './rules.ts';
import { compileShellPattern } from './shell.ts';
import type { ConfiguredToolKind } from './tools.ts';

export type AllowEntry = { readonly kind: RuleKind; readonly match: string };

export type NonInteractive = 'deny' | 'ask-as-deny';

/** A validated config file, before it is merged. */
export type ConfigFile = {
  readonly rules: readonly Rule[];
  readonly overrides: Readonly<Record<string, Action>>;
  readonly allow: readonly AllowEntry[];
  readonly extraRoots: readonly string[];
  readonly toolKinds: Readonly<Record<string, ConfiguredToolKind>>;
  readonly nonInteractive: NonInteractive | undefined;
  readonly confirmTimeoutMs: number | undefined;
};

export class ConfigError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

const ACTIONS: readonly Action[] = ['allow', 'ask', 'deny'];
const RULE_KINDS: readonly RuleKind[] = ['shell', 'read-path', 'write-path', 'path'];
const TOOL_KINDS: readonly ConfiguredToolKind[] = ['shell', 'read-path', 'write-path'];
const NON_INTERACTIVE: readonly NonInteractive[] = ['deny', 'ask-as-deny'];
const TOP_KEYS = new Set([
  'rules',
  'overrides',
  'allow',
  'extraRoots',
  'toolKinds',
  'nonInteractive',
  'confirmTimeoutMs',
]);
const RULE_KEYS = ['id', 'kind', 'action', 'match', 'reason'] as const;
const ALLOW_KEYS = ['kind', 'match'] as const;
const RULE_ID = /^[\w.-]+$/u;

function fail(message: string): never {
  throw new ConfigError(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asRecord(value: unknown, label: string): Record<string, unknown> {
  return isRecord(value) ? value : fail(`${label} must be an object`);
}

function asArray(value: unknown, label: string): unknown[] {
  return Array.isArray(value) ? value : fail(`${label} must be an array`);
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], label: string): T {
  const found = allowed.find((candidate) => candidate === value);
  return found ?? fail(`${label} must be one of ${allowed.join(', ')}`);
}

function nonEmptyString(value: unknown, label: string): string {
  return typeof value === 'string' && value !== ''
    ? value
    : fail(`${label} must be a non-empty string`);
}

function exactKeys(
  value: Readonly<Record<string, unknown>>,
  keys: readonly string[],
  label: string,
): void {
  const unknown = Object.keys(value).find((key) => !keys.includes(key));
  const missing = keys.find((key) => !(key in value));
  if (unknown !== undefined) {
    fail(`${label}: unknown key "${unknown}"`);
  }
  if (missing !== undefined) {
    fail(`${label}: missing key "${missing}"`);
  }
}

function checkMatch(kind: RuleKind, match: string, label: string): void {
  if (kind !== 'shell') {
    return;
  }
  try {
    compileShellPattern(match);
  } catch (error: unknown) {
    fail(`${label}: bad regex ${JSON.stringify(match)}: ${String(error)}`);
  }
}

function parseRule(value: unknown, index: number): Rule {
  const label = `rules[${String(index)}]`;
  const entry = asRecord(value, label);
  exactKeys(entry, RULE_KEYS, label);
  const id = nonEmptyString(entry['id'], `${label}.id`);
  const kind = oneOf(entry['kind'], RULE_KINDS, `${label}.kind`);
  const match = nonEmptyString(entry['match'], `${label}.match`);
  if (!RULE_ID.test(id)) {
    fail(`${label}.id may only contain letters, digits, "_", "." and "-"`);
  }
  checkMatch(kind, match, label);
  return {
    id,
    kind,
    action: oneOf(entry['action'], ACTIONS, `${label}.action`),
    match: [match],
    reason: nonEmptyString(entry['reason'], `${label}.reason`),
  };
}

function parseRules(value: unknown): Rule[] {
  const rules = asArray(value, 'rules').map((entry, index) => parseRule(entry, index));
  const known = new Set(DEFAULT_RULES.map((rule) => rule.id));
  for (const rule of rules) {
    if (known.has(rule.id)) {
      fail(`rules: duplicate id "${rule.id}"`);
    }
    known.add(rule.id);
  }
  return rules;
}

function parseOverrides(value: unknown): Record<string, Action> {
  const known = new Set(DEFAULT_RULES.map((rule) => rule.id));
  const overrides: Record<string, Action> = {};
  for (const [id, action] of Object.entries(asRecord(value, 'overrides'))) {
    if (!known.has(id)) {
      fail(`overrides: "${id}" is not a default rule id`);
    }
    overrides[id] = oneOf(action, ACTIONS, `overrides.${id}`);
  }
  return overrides;
}

function parseAllow(value: unknown): AllowEntry[] {
  return asArray(value, 'allow').map((raw, index) => {
    const label = `allow[${String(index)}]`;
    const entry = asRecord(raw, label);
    exactKeys(entry, ALLOW_KEYS, label);
    const kind = oneOf(entry['kind'], RULE_KINDS, `${label}.kind`);
    const match = nonEmptyString(entry['match'], `${label}.match`);
    checkMatch(kind, match, label);
    return { kind, match };
  });
}

function parseExtraRoots(value: unknown): string[] {
  return asArray(value, 'extraRoots').map((entry) => nonEmptyString(entry, 'extraRoots[]'));
}

function parseToolKinds(value: unknown): Record<string, ConfiguredToolKind> {
  const kinds: Record<string, ConfiguredToolKind> = {};
  for (const [name, kind] of Object.entries(asRecord(value, 'toolKinds'))) {
    kinds[name] = oneOf(kind, TOOL_KINDS, `toolKinds.${name}`);
  }
  return kinds;
}

function parseNonInteractive(value: unknown): NonInteractive {
  return oneOf(value, NON_INTERACTIVE, 'nonInteractive');
}

function parseTimeout(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0
    ? value
    : fail('confirmTimeoutMs must be a positive integer');
}

function field<T>(
  raw: Readonly<Record<string, unknown>>,
  key: string,
  parse: (value: unknown) => T,
): T | undefined {
  return key in raw ? parse(raw[key]) : undefined;
}

function parseJsonObject(text: string): Record<string, unknown> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error: unknown) {
    return fail(`invalid JSON: ${String(error)}`);
  }
  const record = asRecord(raw, 'top level');
  const unknown = Object.keys(record).find((key) => !TOP_KEYS.has(key));
  return unknown === undefined ? record : fail(`unknown key "${unknown}"`);
}

/** Parse and validate one config file. Throws {@link ConfigError} on the first problem. */
export function parseConfigFile(text: string): ConfigFile {
  const raw = parseJsonObject(text);
  return {
    rules: field(raw, 'rules', parseRules) ?? [],
    overrides: field(raw, 'overrides', parseOverrides) ?? {},
    allow: field(raw, 'allow', parseAllow) ?? [],
    extraRoots: field(raw, 'extraRoots', parseExtraRoots) ?? [],
    toolKinds: field(raw, 'toolKinds', parseToolKinds) ?? {},
    nonInteractive: field(raw, 'nonInteractive', parseNonInteractive),
    confirmTimeoutMs: field(raw, 'confirmTimeoutMs', parseTimeout),
  };
}
