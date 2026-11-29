import { isCount, isRecord, isSeconds } from '@devastion/pi-lib';
import { readJsonFile } from '@devastion/pi-lib/config';

import { isAllowedUrl } from './channels/ntfy.ts';
import { DESKTOP_SETTINGS, KINDS, TERMINAL_SETTINGS } from './types.ts';
import type { DesktopSetting, Kind, NotifyConfig, TerminalSetting } from './types.ts';

export function defaultConfig(): NotifyConfig {
  return {
    events: { done: true, aborted: false, error: true, waiting: true, 'subagent-done': false },
    minDurationSec: 15,
    promptDelayMs: 3000,
    rateLimitSec: 10,
    onlyWhenUnfocused: true,
    terminal: 'auto',
    desktop: 'auto',
    ntfy: { url: '', includeSummary: false },
  };
}

export type ConfigResult = { readonly config: NotifyConfig; readonly warnings: string[] };

type Warn = (message: string) => void;

function isBoolean(value: unknown): value is boolean {
  return typeof value === 'boolean';
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function oneOf<T extends string>(allowed: readonly T[]): (value: unknown) => value is T {
  return (value): value is T => typeof value === 'string' && allowed.some((item) => item === value);
}

type Field<T> = {
  readonly raw: Readonly<Record<string, unknown>>;
  readonly path: string;
  readonly key: string;
  readonly guard: (value: unknown) => value is T;
  readonly expects: string;
  readonly fallback: T;
  readonly warn: Warn;
};

function field<T>(f: Field<T>): T {
  const value = f.raw[f.key];
  if (value === undefined) {
    return f.fallback;
  }
  if (f.guard(value)) {
    return value;
  }
  f.warn(`notify: "${f.path}${f.key}" must be ${f.expects}; using ${JSON.stringify(f.fallback)}`);
  return f.fallback;
}

function section(
  raw: Readonly<Record<string, unknown>>,
  key: string,
  warn: Warn,
): Readonly<Record<string, unknown>> {
  const value = raw[key];
  if (value === undefined) {
    return {};
  }
  if (isRecord(value)) {
    return value;
  }
  warn(`notify: "${key}" must be an object; using defaults`);
  return {};
}

function buildEvents(raw: Readonly<Record<string, unknown>>, warn: Warn): Record<Kind, boolean> {
  const defaults = defaultConfig().events;
  const events = section(raw, 'events', warn);
  for (const key of Object.keys(events)) {
    if (!KINDS.some((kind) => kind === key)) {
      warn(`notify: unknown event "events.${key}" ignored`);
    }
  }
  function read(kind: Kind): boolean {
    return field({
      raw: events,
      path: 'events.',
      key: kind,
      guard: isBoolean,
      expects: 'true or false',
      fallback: defaults[kind],
      warn,
    });
  }
  return {
    done: read('done'),
    aborted: read('aborted'),
    error: read('error'),
    waiting: read('waiting'),
    'subagent-done': read('subagent-done'),
  };
}

function buildNtfy(raw: Readonly<Record<string, unknown>>, warn: Warn): NotifyConfig['ntfy'] {
  const ntfy = section(raw, 'ntfy', warn);
  const base = { raw: ntfy, path: 'ntfy.', warn };
  const url = field({
    ...base,
    key: 'url',
    guard: isString,
    expects: 'a string',
    fallback: '',
  });
  const allowed = url === '' || isAllowedUrl(url);
  if (!allowed) {
    warn(
      'notify: "ntfy.url" must be https://, or http://localhost or http://127.0.0.1; push is off',
    );
  }
  return {
    url: allowed ? url : '',
    includeSummary: field({
      ...base,
      key: 'includeSummary',
      guard: isBoolean,
      expects: 'true or false',
      fallback: false,
    }),
  };
}

const KNOWN_KEYS = Object.keys(defaultConfig());

function buildConfig(raw: Readonly<Record<string, unknown>>, warn: Warn): NotifyConfig {
  const defaults = defaultConfig();
  const base = { raw, path: '', warn };
  return {
    events: buildEvents(raw, warn),
    minDurationSec: field({
      ...base,
      key: 'minDurationSec',
      guard: isSeconds,
      expects: 'a number >= 0',
      fallback: defaults.minDurationSec,
    }),
    promptDelayMs: field({
      ...base,
      key: 'promptDelayMs',
      guard: isCount(0),
      expects: 'an integer >= 0',
      fallback: defaults.promptDelayMs,
    }),
    rateLimitSec: field({
      ...base,
      key: 'rateLimitSec',
      guard: isSeconds,
      expects: 'a number >= 0',
      fallback: defaults.rateLimitSec,
    }),
    onlyWhenUnfocused: field({
      ...base,
      key: 'onlyWhenUnfocused',
      guard: isBoolean,
      expects: 'true or false',
      fallback: defaults.onlyWhenUnfocused,
    }),
    terminal: field<TerminalSetting>({
      ...base,
      key: 'terminal',
      guard: oneOf(TERMINAL_SETTINGS),
      expects: `one of ${TERMINAL_SETTINGS.join(', ')}`,
      fallback: defaults.terminal,
    }),
    desktop: field<DesktopSetting>({
      ...base,
      key: 'desktop',
      guard: oneOf(DESKTOP_SETTINGS),
      expects: `one of ${DESKTOP_SETTINGS.join(', ')}`,
      fallback: defaults.desktop,
    }),
    ntfy: buildNtfy(raw, warn),
  };
}

/** Merges `raw` over the defaults. A bad value falls back to its default with one warning. */
export function validateConfig(raw: unknown, source: string): ConfigResult {
  if (!isRecord(raw)) {
    return {
      config: defaultConfig(),
      warnings: [`notify: ${source} must hold a JSON object; using defaults`],
    };
  }
  const warnings = Object.keys(raw)
    .filter((key) => !KNOWN_KEYS.includes(key))
    .map((key) => `notify: unknown key "${key}" in ${source} ignored`);
  const config = buildConfig(raw, (message) => {
    warnings.push(message);
  });
  return { config, warnings };
}

/** Reads the global file. A missing file is normal; any other failure falls back with a warning. */
export async function loadConfig(path: string): Promise<ConfigResult> {
  const file = await readJsonFile(path);
  switch (file.kind) {
    case 'ok': {
      return validateConfig(file.value, path);
    }
    case 'missing': {
      return { config: defaultConfig(), warnings: [] };
    }
    case 'unreadable': {
      return {
        config: defaultConfig(),
        warnings: [`notify: cannot read ${path}: ${String(file.error)}`],
      };
    }
    case 'invalid': {
      return {
        config: defaultConfig(),
        warnings: [`notify: invalid JSON in ${path}: ${String(file.error)}`],
      };
    }
    default: {
      return file satisfies never;
    }
  }
}
