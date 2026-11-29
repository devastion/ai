import { isRecord } from '@devastion/pi-lib';
import { describeError, readJsonFile } from '@devastion/pi-lib/config';

import type { Pattern } from './patterns.ts';

export type Config = {
  readonly enabled: boolean;
  readonly envNames: readonly string[];
  readonly patterns: readonly Pattern[];
  readonly allow: readonly string[];
  readonly minValueLength: number;
  readonly scanDotenv: boolean;
};

export type LoadedConfig = { readonly config: Config; readonly warnings: readonly string[] };

export const DEFAULT_MIN_VALUE_LENGTH = 8;

export const DEFAULT_CONFIG: Config = {
  enabled: true,
  envNames: [],
  patterns: [],
  allow: [],
  minValueLength: DEFAULT_MIN_VALUE_LENGTH,
  scanDotenv: true,
};

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item !== '')
    : [];
}

function addList(value: unknown): unknown[] {
  if (!isRecord(value) || !Array.isArray(value['add'])) {
    return [];
  }
  const list: unknown[] = value['add'];
  return list;
}

/** A custom pattern is a regex source string, or `{ id, regex }`. Returns `undefined` if invalid. */
function compilePattern(entry: unknown, index: number): Pattern | undefined {
  const source = isRecord(entry) ? entry['regex'] : entry;
  const rawId = isRecord(entry) ? entry['id'] : undefined;
  if (typeof source !== 'string' || source === '') {
    return undefined;
  }
  try {
    const regex = new RegExp(source, 'gu');
    // A pattern that matches the empty string would insert a placeholder everywhere.
    if (regex.test('')) {
      return undefined;
    }
    regex.lastIndex = 0;
    return {
      id: typeof rawId === 'string' && rawId !== '' ? rawId : `custom-${String(index + 1)}`,
      regex,
    };
  } catch {
    return undefined;
  }
}

export function parseConfig(raw: unknown): LoadedConfig {
  if (!isRecord(raw)) {
    return {
      config: DEFAULT_CONFIG,
      warnings: ['redact: config is not an object; using defaults'],
    };
  }
  const warnings: string[] = [];
  const entries = addList(raw['patterns']);
  const patterns = entries.map((entry, index) => compilePattern(entry, index));
  const valid = patterns.filter((pattern) => pattern !== undefined);
  if (valid.length < entries.length) {
    warnings.push(`redact: dropped ${String(entries.length - valid.length)} invalid pattern(s)`);
  }
  const min = raw['minValueLength'];
  return {
    config: {
      enabled: raw['enabled'] !== false,
      envNames: strings(addList(raw['envNames'])),
      patterns: valid,
      allow: strings(raw['allow']),
      minValueLength:
        typeof min === 'number' && Number.isInteger(min) && min > 0
          ? min
          : DEFAULT_MIN_VALUE_LENGTH,
      scanDotenv: raw['scanDotenv'] !== false,
    },
    warnings,
  };
}

/** Reads the global config. A missing file means defaults; an unreadable one warns. */
export async function loadConfig(path: string): Promise<LoadedConfig> {
  const file = await readJsonFile(path);
  switch (file.kind) {
    case 'ok': {
      return parseConfig(file.value);
    }
    case 'missing': {
      return { config: DEFAULT_CONFIG, warnings: [] };
    }
    case 'unreadable':
    case 'invalid': {
      return {
        config: DEFAULT_CONFIG,
        warnings: [`redact: cannot use ${path}: ${describeError(file.error)}; using defaults`],
      };
    }
    default: {
      return { config: DEFAULT_CONFIG, warnings: [] };
    }
  }
}
