import { isRecord } from '@devastion/pi-lib';
import { describeError, readJsonFile } from '@devastion/pi-lib/config';

export type CommandSpec = {
  readonly name: string;
  readonly cmd: readonly string[];
  readonly timeoutSec?: number | undefined;
};

export type Config = {
  readonly enabled: boolean;
  readonly maxRounds: number;
  readonly timeoutSec: number;
  readonly autoDetect: boolean;
  readonly includeTests: boolean;
  readonly outputLines: number;
  /** `undefined` means autodetect; a list replaces autodetection. */
  readonly commands: readonly CommandSpec[] | undefined;
};

export const DEFAULT_CONFIG: Config = {
  enabled: true,
  maxRounds: 2,
  timeoutSec: 300,
  autoDetect: true,
  includeTests: true,
  outputLines: 40,
  commands: undefined,
};

export type LoadedConfig = { readonly config: Config; readonly warnings: readonly string[] };

const MAX_ROUNDS_LIMIT = 5;
const MAX_OUTPUT_LINES = 500;

type Layer = { -readonly [K in keyof Config]?: Config[K] };
type Section = { readonly partial: Layer; readonly warnings: readonly string[] };
type Raw = Readonly<Record<string, unknown>>;

function integerIn(value: unknown, min: number, max: number): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
    ? value
    : undefined;
}

function positiveNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
}

function isCommandLine(parts: readonly unknown[]): parts is string[] {
  return parts.length > 0 && parts.every((part) => typeof part === 'string' && part !== '');
}

function parseCommand(entry: unknown): CommandSpec | undefined {
  if (!isRecord(entry)) {
    return undefined;
  }
  const { name, cmd, timeoutSec } = entry;
  if (typeof name !== 'string' || name === '' || !Array.isArray(cmd)) {
    return undefined;
  }
  const parts: unknown[] = cmd;
  if (!isCommandLine(parts)) {
    return undefined;
  }
  if (timeoutSec !== undefined && positiveNumber(timeoutSec) === undefined) {
    return undefined;
  }
  return { name, cmd: parts, timeoutSec: positiveNumber(timeoutSec) };
}

function parseCommands(value: unknown): CommandSpec[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const entries: unknown[] = value;
  const parsed = entries.map((entry) => parseCommand(entry));
  return parsed.every((entry) => entry !== undefined) ? parsed : undefined;
}

type Reader = { readonly key: keyof Config; readonly parse: (value: unknown) => unknown };

const READERS: readonly Reader[] = [
  { key: 'enabled', parse: (v) => (typeof v === 'boolean' ? v : undefined) },
  { key: 'maxRounds', parse: (v) => integerIn(v, 0, MAX_ROUNDS_LIMIT) },
  { key: 'timeoutSec', parse: (v) => positiveNumber(v) },
  { key: 'autoDetect', parse: (v) => (typeof v === 'boolean' ? v : undefined) },
  { key: 'includeTests', parse: (v) => (typeof v === 'boolean' ? v : undefined) },
  { key: 'outputLines', parse: (v) => integerIn(v, 1, MAX_OUTPUT_LINES) },
  { key: 'commands', parse: (v) => parseCommands(v) },
];

function readKey(raw: Raw, source: string, reader: Reader): Section {
  if (!(reader.key in raw)) {
    return { partial: {}, warnings: [] };
  }
  const value = reader.parse(raw[reader.key]);
  return value === undefined
    ? {
        partial: {},
        warnings: [`verify-gate: ${source}: invalid ${reader.key}, using the default`],
      }
    : { partial: { [reader.key]: value }, warnings: [] };
}

/** Validates one config file. Invalid keys are dropped with a warning; this never throws. */
export function parseConfigFile(
  raw: unknown,
  source: string,
): { readonly partial: Layer; readonly warnings: string[] } {
  if (!isRecord(raw)) {
    return { partial: {}, warnings: [`verify-gate: ${source} must contain a JSON object`] };
  }
  const sections = READERS.map((reader) => readKey(raw, source, reader));
  const partial: Layer = {};
  for (const section of sections) {
    Object.assign(partial, section.partial);
  }
  return { partial, warnings: sections.flatMap((section) => section.warnings) };
}

async function loadLayer(path: string, config: Config): Promise<LoadedConfig> {
  const file = await readJsonFile(path);
  if (file.kind === 'missing') {
    return { config, warnings: [] };
  }
  if (file.kind !== 'ok') {
    return { config, warnings: [`verify-gate: cannot read ${path}: ${describeError(file.error)}`] };
  }
  const parsed = parseConfigFile(file.value, path);
  return { config: { ...config, ...parsed.partial }, warnings: parsed.warnings };
}

/**
 * Loads the global file, then the project file, which overrides per key. The project file can
 * declare commands to run, so the caller passes `projectPath` only for a trusted project.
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
