import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { isRecord } from '@devastion/pi-lib';

import type { Config } from './types.ts';

/** Resolved once at module load, as in the source extension. */
export const defaultConfigPath = join(homedir(), '.pi/agent/hs-bridge.json');

const MAX_PORT = 65_535;
const TOKEN_PATTERN = /^[0-9a-f]{64}$/u;

function invalidConfig(): Error {
  return new Error('invalid bridge config');
}

/**
 * Validates parsed `hs-bridge.json` with the source's rules. `port` must be an integer from 1 to
 * 65535. The token is converted to a string, as the source's `RegExp.test` and `Authorization`
 * template literal both did, and that string must be 64 lowercase hex digits. A one-element array
 * such as `["<hex>"]` therefore passes, and the result holds the converted string, so `token` is a
 * string at run time and the wire header matches the source byte for byte.
 */
export function parseConfig(value: unknown): Config {
  if (!isRecord(value)) {
    throw invalidConfig();
  }
  const { port, token } = value;
  if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > MAX_PORT) {
    throw invalidConfig();
  }
  // Deliberate coercion: the source matched and sent `${token}`, not only string tokens.
  const text = String(token);
  if (!TOKEN_PATTERN.test(text)) {
    throw invalidConfig();
  }
  return { port, token: text, ...('features' in value ? { features: value['features'] } : {}) };
}

/** Reads and validates the bridge config. Rejects on a missing file, bad JSON or bad values. */
export async function readConfig(path: string = defaultConfigPath): Promise<Config> {
  const text = await readFile(path, 'utf8');
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new SyntaxError('invalid bridge config JSON');
  }
  return parseConfig(value);
}

/**
 * The source's `(config.features ?? {})[name] !== false`: a feature is off only when the config
 * sets it to exactly `false`. Any other value, or a missing or non-object `features`, leaves it on.
 */
export function featureEnabled(features: unknown, name: 'beacon' | 'titlemap'): boolean {
  return !isRecord(features) || features[name] !== false;
}
