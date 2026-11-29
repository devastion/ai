import { isRecord } from '@devastion/pi-lib';
import { readJsonFile } from '@devastion/pi-lib/config';
import type { JsonFile } from '@devastion/pi-lib/config';

import { TIERS, isThinkingLevel, isTier, mapTiers } from './types.ts';
import type { Preset, PresetEntry, PresetSource, Tier, TierModel } from './types.ts';

export type LoadedPresets = {
  readonly presets: ReadonlyMap<string, PresetEntry>;
  /** One message per skipped file or preset, for `ctx.ui.notify(…, 'warning')`. */
  readonly warnings: readonly string[];
};

type Parsed<T> = { readonly value: T } | { readonly error: string };

function parseThinking(raw: unknown, label: string): Parsed<TierModel['thinking']> {
  if (raw === undefined || isThinkingLevel(raw)) {
    return { value: raw };
  }
  return { error: `${label}: unknown thinking level` };
}

function parseTierModel(raw: unknown, label: string): Parsed<TierModel> {
  if (!isRecord(raw)) {
    return { error: `${label}: must be an object` };
  }
  const { provider, model } = raw;
  if (
    typeof provider !== 'string' ||
    provider === '' ||
    typeof model !== 'string' ||
    model === ''
  ) {
    return { error: `${label}: provider and model must be non-empty strings` };
  }
  const thinking = parseThinking(raw['thinking'], label);
  if ('error' in thinking) {
    return thinking;
  }
  return {
    value:
      thinking.value === undefined
        ? { provider, model }
        : { provider, model, thinking: thinking.value },
  };
}

function parseTiers(raw: unknown): Parsed<Record<Tier, TierModel>> {
  if (!isRecord(raw)) {
    return { error: 'tiers must be an object' };
  }
  const parsed = mapTiers((tier) => parseTierModel(raw[tier], `tiers.${tier}`));
  for (const tier of TIERS) {
    const result = parsed[tier];
    if ('error' in result) {
      return result;
    }
  }
  const [strong, mid, cheap] = [parsed.strong, parsed.mid, parsed.cheap];
  if ('error' in strong || 'error' in mid || 'error' in cheap) {
    return { error: 'tiers must define strong, mid and cheap' };
  }
  return { value: { strong: strong.value, mid: mid.value, cheap: cheap.value } };
}

function parseMain(raw: unknown): Parsed<Preset['main']> {
  if (!isRecord(raw) || !isTier(raw['tier'])) {
    return { error: 'main.tier must be strong, mid or cheap' };
  }
  const { tier } = raw;
  const thinking = parseThinking(raw['thinking'], 'main.thinking');
  if ('error' in thinking) {
    return thinking;
  }
  return { value: thinking.value === undefined ? { tier } : { tier, thinking: thinking.value } };
}

function parseOptional(
  raw: Record<string, unknown>,
): Parsed<Pick<Preset, 'instructions' | 'confirm'>> {
  const { instructions, confirm } = raw;
  if (
    (instructions !== undefined && typeof instructions !== 'string') ||
    (confirm !== undefined && typeof confirm !== 'string')
  ) {
    return { error: 'instructions and confirm must be strings' };
  }
  return {
    value: {
      ...(instructions === undefined ? {} : { instructions }),
      ...(confirm === undefined ? {} : { confirm }),
    },
  };
}

function parseCore(
  raw: Record<string, unknown>,
): Parsed<Pick<Preset, 'description' | 'main' | 'tiers'>> {
  const { description } = raw;
  if (typeof description !== 'string') {
    return { error: 'description must be a string' };
  }
  const main = parseMain(raw['main']);
  if ('error' in main) {
    return main;
  }
  const tiers = parseTiers(raw['tiers']);
  return 'error' in tiers
    ? tiers
    : { value: { description, main: main.value, tiers: tiers.value } };
}

export function parsePreset(raw: unknown): Parsed<Preset> {
  if (!isRecord(raw)) {
    return { error: 'must be an object' };
  }
  const core = parseCore(raw);
  if ('error' in core) {
    return core;
  }
  const optional = parseOptional(raw);
  return 'error' in optional ? optional : { value: { ...core.value, ...optional.value } };
}

export function parsePresetFile(
  file: JsonFile,
  path: string,
  source: PresetSource,
): { readonly entries: readonly PresetEntry[]; readonly warnings: readonly string[] } {
  if (file.kind === 'missing') {
    return { entries: [], warnings: [] };
  }
  if (file.kind !== 'ok') {
    return { entries: [], warnings: [`preset: skipped ${path} (${file.kind})`] };
  }
  if (!isRecord(file.value)) {
    return { entries: [], warnings: [`preset: skipped ${path} (must be an object of presets)`] };
  }
  const entries: PresetEntry[] = [];
  const warnings: string[] = [];
  for (const [name, raw] of Object.entries(file.value)) {
    const parsed = parsePreset(raw);
    if ('error' in parsed) {
      warnings.push(`preset: skipped "${name}" in ${path} (${parsed.error})`);
    } else {
      entries.push({ name, preset: parsed.value, source });
    }
  }
  return { entries, warnings };
}

/**
 * Reads the global file, then the project file (the caller passes `projectPath` only for a
 * trusted project). A project preset replaces a global one of the same name whole.
 */
export async function loadPresets(paths: {
  readonly globalPath: string;
  readonly projectPath?: string | undefined;
  readonly read?: (path: string) => Promise<JsonFile>;
}): Promise<LoadedPresets> {
  const read = paths.read ?? readJsonFile;
  const presets = new Map<string, PresetEntry>();
  const warnings: string[] = [];
  const layers: Array<readonly [string, PresetSource]> = [[paths.globalPath, 'global']];
  if (paths.projectPath !== undefined) {
    layers.push([paths.projectPath, 'project']);
  }
  for (const [path, source] of layers) {
    // oxlint-disable-next-line no-await-in-loop -- the project layer must win, so the order matters
    const parsed = parsePresetFile(await read(path), path, source);
    for (const entry of parsed.entries) {
      presets.set(entry.name, entry);
    }
    warnings.push(...parsed.warnings);
  }
  return { presets, warnings };
}
