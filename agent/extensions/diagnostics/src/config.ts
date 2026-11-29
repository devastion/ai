import { isRecord } from '@devastion/pi-lib';
import { describeError, readJsonFile } from '@devastion/pi-lib/config';

import { isNonEmptyStrings, parseCustom, positive } from './custom-checker.ts';
import type { CustomChecker } from './custom-checker.ts';
import type { Severity } from './diagnostic.ts';

export { BUILTIN_IDS } from './custom-checker.ts';
export type { CustomChecker } from './custom-checker.ts';

export type CheckerOverride = { readonly enabled?: boolean; readonly timeoutMs?: number };

export type Config = {
  readonly enabled: boolean;
  readonly severities: readonly Severity[];
  readonly debounceMs: number;
  readonly maxWaitMs: number;
  readonly maxPerFile: number;
  readonly maxElsewhere: number;
  readonly checkers: Readonly<Record<string, CheckerOverride>>;
  readonly custom: readonly CustomChecker[];
};

export const DEFAULT_CONFIG: Config = {
  enabled: true,
  severities: ['error'],
  debounceMs: 200,
  maxWaitMs: 20_000,
  maxPerFile: 20,
  maxElsewhere: 20,
  checkers: { tsc: { enabled: true }, ruff: { enabled: true }, pyright: { enabled: false } },
  custom: [],
};

export type LoadedConfig = { readonly config: Config; readonly warnings: readonly string[] };

const SEVERITIES: readonly Severity[] = ['error', 'warning', 'info'];

type Partial_ = { -readonly [K in keyof Config]?: Config[K] };

function nonNegative(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined;
}

function isSeverities(value: unknown): value is Severity[] {
  return (
    isNonEmptyStrings(value) && value.every((s) => (SEVERITIES as readonly string[]).includes(s))
  );
}

type Section = { readonly partial: Partial_; readonly warnings: readonly string[] };

const NO_SECTION: Section = { partial: {}, warnings: [] };

function invalidMessage(source: string, key: string): string {
  return `diagnostics: ${source}: invalid ${key}, using the default`;
}

function invalid(source: string, key: string): Section {
  return { partial: {}, warnings: [invalidMessage(source, key)] };
}

function readEnabled(raw: Readonly<Record<string, unknown>>, source: string): Section {
  if (!('enabled' in raw)) {
    return NO_SECTION;
  }
  const { enabled } = raw;
  return typeof enabled === 'boolean'
    ? { partial: { enabled }, warnings: [] }
    : invalid(source, 'enabled');
}

function readSeverities(raw: Readonly<Record<string, unknown>>, source: string): Section {
  if (!('severities' in raw)) {
    return NO_SECTION;
  }
  const { severities } = raw;
  return isSeverities(severities)
    ? { partial: { severities }, warnings: [] }
    : invalid(source, 'severities');
}

const NUMBER_KEYS = ['debounceMs', 'maxWaitMs', 'maxPerFile', 'maxElsewhere'] as const;

function readNumber(
  raw: Readonly<Record<string, unknown>>,
  source: string,
  key: (typeof NUMBER_KEYS)[number],
): Section {
  if (!(key in raw)) {
    return NO_SECTION;
  }
  const value = key === 'debounceMs' ? nonNegative(raw[key]) : positive(raw[key]);
  return value === undefined ? invalid(source, key) : { partial: { [key]: value }, warnings: [] };
}

function parseOverride(entry: Readonly<Record<string, unknown>>): CheckerOverride {
  const timeoutMs = positive(entry['timeoutMs']);
  const { enabled } = entry;
  return {
    ...(typeof enabled === 'boolean' ? { enabled } : {}),
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  };
}

function parseOverrides(list: Readonly<Record<string, unknown>>, source: string): Section {
  const checkers: Record<string, CheckerOverride> = {};
  const warnings: string[] = [];
  for (const [id, entry] of Object.entries(list)) {
    if (isRecord(entry)) {
      checkers[id] = parseOverride(entry);
    } else {
      warnings.push(invalidMessage(source, `checkers.${id}`));
    }
  }
  return { partial: { checkers }, warnings };
}

function readCheckers(raw: Readonly<Record<string, unknown>>, source: string): Section {
  if (!('checkers' in raw)) {
    return NO_SECTION;
  }
  const list = raw['checkers'];
  return isRecord(list) ? parseOverrides(list, source) : invalid(source, 'checkers');
}

function parseCustoms(list: readonly unknown[], source: string): Section {
  const ids: string[] = [];
  const custom: CustomChecker[] = [];
  const warnings: string[] = [];
  for (const entry of list) {
    const parsed = parseCustom(entry, ids);
    if (typeof parsed === 'string') {
      warnings.push(`diagnostics: ${source}: skipped ${parsed}`);
    } else {
      ids.push(parsed.id);
      custom.push(parsed);
    }
  }
  return { partial: { custom }, warnings };
}

function readCustom(raw: Readonly<Record<string, unknown>>, source: string): Section {
  if (!('custom' in raw)) {
    return NO_SECTION;
  }
  const list: unknown = raw['custom'];
  return Array.isArray(list)
    ? parseCustoms(list as readonly unknown[], source)
    : invalid(source, 'custom');
}

/** Validates one config file. Invalid pieces are dropped with a warning; this never throws. */
export function parseConfigFile(
  raw: unknown,
  source: string,
): { readonly partial: Partial_; readonly warnings: string[] } {
  if (!isRecord(raw)) {
    return { partial: {}, warnings: [`diagnostics: ${source} must contain a JSON object`] };
  }
  const sections = [
    readEnabled(raw, source),
    readSeverities(raw, source),
    ...NUMBER_KEYS.map((key) => readNumber(raw, source, key)),
    readCheckers(raw, source),
    readCustom(raw, source),
  ];
  const partial: Partial_ = {};
  for (const section of sections) {
    Object.assign(partial, section.partial);
  }
  return { partial, warnings: sections.flatMap((section) => section.warnings) };
}

function mergeCheckers(base: Config, layer: Partial_): Record<string, CheckerOverride> {
  const checkers: Record<string, CheckerOverride> = { ...base.checkers };
  for (const [id, override] of Object.entries(layer.checkers ?? {})) {
    checkers[id] = { ...checkers[id], ...override };
  }
  return checkers;
}

function mergeCustom(base: Config, layer: Partial_): CustomChecker[] {
  const custom = new Map(base.custom.map((c) => [c.id, c]));
  for (const c of layer.custom ?? []) {
    custom.set(c.id, c);
  }
  return [...custom.values()];
}

/** Later layers win per key. `checkers` merge per checker id and `custom` merges by id. */
export function mergeConfig(base: Config, layer: Partial_): Config {
  return {
    enabled: layer.enabled ?? base.enabled,
    severities: layer.severities ?? base.severities,
    debounceMs: layer.debounceMs ?? base.debounceMs,
    maxWaitMs: layer.maxWaitMs ?? base.maxWaitMs,
    maxPerFile: layer.maxPerFile ?? base.maxPerFile,
    maxElsewhere: layer.maxElsewhere ?? base.maxElsewhere,
    checkers: mergeCheckers(base, layer),
    custom: mergeCustom(base, layer),
  };
}

async function loadLayer(path: string, config: Config): Promise<LoadedConfig> {
  const file = await readJsonFile(path);
  if (file.kind === 'missing') {
    return { config, warnings: [] };
  }
  if (file.kind !== 'ok') {
    return { config, warnings: [`diagnostics: cannot read ${path}: ${describeError(file.error)}`] };
  }
  const parsed = parseConfigFile(file.value, path);
  return { config: mergeConfig(config, parsed.partial), warnings: parsed.warnings };
}

/**
 * Loads the global file, then the project file. The project file can declare commands to run, so
 * the caller passes `projectPath` only for a trusted project.
 */
export async function loadConfig(paths: {
  readonly globalPath: string;
  readonly projectPath: string | undefined;
}): Promise<LoadedConfig> {
  let config = DEFAULT_CONFIG;
  const warnings: string[] = [];
  for (const path of [paths.globalPath, paths.projectPath]) {
    if (path !== undefined) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- the project file must override the global one
      const layer = await loadLayer(path, config);
      ({ config } = layer);
      warnings.push(...layer.warnings);
    }
  }
  return { config, warnings };
}
