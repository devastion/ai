import { isRecord } from '@devastion/pi-lib';
import { agentConfigPath, describeError, readJsonFile } from '@devastion/pi-lib/config';

import { DEFAULT_KEEP, DEFAULT_NOISE } from './patterns.ts';

export type Config = {
  readonly enabled: boolean;
  readonly noise: readonly RegExp[];
  readonly keep: readonly RegExp[];
  readonly passthrough: readonly string[];
  readonly minLinesSaved: number;
  readonly minRatioSaved: number;
};

export type LoadedConfig = { readonly config: Config; readonly warnings: readonly string[] };

export const DEFAULT_CONFIG: Config = {
  enabled: true,
  noise: DEFAULT_NOISE,
  keep: DEFAULT_KEEP,
  passthrough: [],
  minLinesSaved: 20,
  minRatioSaved: 0.1,
};

export const CONFIG_FILE = 'output-filter.json';

export function configPath(): string {
  return agentConfigPath(CONFIG_FILE);
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

function section(raw: Readonly<Record<string, unknown>>, key: string): Record<string, unknown> {
  const value = raw[key];
  return isRecord(value) ? value : {};
}

function nonNegative(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;
}

/** Compiles sources; the invalid ones are dropped and returned for one warning. */
function compile(sources: readonly string[]): { ok: RegExp[]; bad: string[] } {
  const ok: RegExp[] = [];
  const bad: string[] = [];
  for (const source of sources) {
    try {
      ok.push(new RegExp(source, 'u'));
    } catch {
      bad.push(source);
    }
  }
  return { ok, bad };
}

function parse(raw: Readonly<Record<string, unknown>>): LoadedConfig {
  const noise = section(raw, 'noise');
  const added = compile(strings(noise['add']));
  const addedKeep = compile(strings(section(raw, 'keep')['add']));
  const dropped = [...added.bad, ...addedKeep.bad];
  return {
    config: {
      enabled: raw['enabled'] !== false,
      noise: [...(noise['replaceDefaults'] === true ? [] : DEFAULT_NOISE), ...added.ok],
      keep: [...DEFAULT_KEEP, ...addedKeep.ok],
      passthrough: strings(section(raw, 'passthrough')['add']),
      minLinesSaved: nonNegative(raw['minLinesSaved'], DEFAULT_CONFIG.minLinesSaved),
      minRatioSaved: nonNegative(raw['minRatioSaved'], DEFAULT_CONFIG.minRatioSaved),
    },
    warnings:
      dropped.length === 0
        ? []
        : [
            `output-filter: ignored invalid regexes: ${dropped.map((s) => JSON.stringify(s)).join(', ')}`,
          ],
  };
}

/** Reads the global config. Never throws: problems become warnings and defaults apply. */
export async function loadConfig(path: string): Promise<LoadedConfig> {
  const file = await readJsonFile(path);
  if (file.kind === 'missing') {
    return { config: DEFAULT_CONFIG, warnings: [] };
  }
  if (file.kind !== 'ok') {
    return {
      config: DEFAULT_CONFIG,
      warnings: [`output-filter: cannot use ${path}: ${describeError(file.error)}; using defaults`],
    };
  }
  if (!isRecord(file.value)) {
    return {
      config: DEFAULT_CONFIG,
      warnings: [`output-filter: ${path} must hold a JSON object; using defaults`],
    };
  }
  return parse(file.value);
}
