import { isRecord } from '@devastion/pi-lib';
import { agentConfigPath, createConfigLoader } from '@devastion/pi-lib/config';
import type { LoadedJson } from '@devastion/pi-lib/config';

import { publicClient } from './client.ts';
import type { ClientConfig, ClientSource } from './client.ts';
import { DEFAULT_BASE_URL, PROVIDER_ID } from './meta.ts';

export type Config = {
  readonly baseUrl: string;
  /**
   * OAuth client: a complete custom pair (environment, then antigravity.json) or the built-in
   * Antigravity desktop client. A half-set custom pair is an error, never mixed with another source.
   */
  readonly client: ClientConfig;
  /** Google Cloud project; `ANTIGRAVITY_PROJECT_ID` and discovery come after it. */
  readonly projectId: string | undefined;
  /** Replaces the model id sent on the wire, for every model. */
  readonly runtimeModel: string | undefined;
  /** Image input is off until the wire format is verified live. */
  readonly imageInput: boolean;
};

export type Env = Readonly<Record<string, string | undefined>>;

export const ENV_NAMES = {
  baseUrl: 'ANTIGRAVITY_BASE_URL',
  clientId: 'ANTIGRAVITY_CLIENT_ID',
  clientSecret: 'ANTIGRAVITY_CLIENT_SECRET',
  projectId: 'ANTIGRAVITY_PROJECT_ID',
  runtimeModel: 'ANTIGRAVITY_RUNTIME_MODEL',
} as const;

const ENV_REFERENCE = /^\$(?<name>[A-Z_][A-Z0-9_]*)$/iu;
const HTTPS_PROTOCOL = 'https:';
const GOOGLE_API_SUFFIX = '.googleapis.com';

/**
 * Returns the normalised base URL or throws. Requests carry a bearer token, so the host must be
 * a Google API host over https, with no credentials, query or fragment in the URL.
 */
export function validateBaseUrl(value: string): string {
  if (!URL.canParse(value)) {
    throw new Error(`${PROVIDER_ID}: baseUrl is not a URL`);
  }
  const url = new URL(value);
  if (url.protocol !== HTTPS_PROTOCOL) {
    throw new Error(`${PROVIDER_ID}: baseUrl must use https`);
  }
  if (url.username !== '' || url.password !== '') {
    throw new Error(`${PROVIDER_ID}: baseUrl must not contain credentials`);
  }
  if (url.hostname !== 'googleapis.com' && !url.hostname.endsWith(GOOGLE_API_SUFFIX)) {
    throw new Error(`${PROVIDER_ID}: baseUrl host must be *.googleapis.com`);
  }
  if (url.search !== '' || url.hash !== '') {
    throw new Error(`${PROVIDER_ID}: baseUrl must not contain a query or fragment`);
  }
  return `${url.origin}${url.pathname.replace(/\/+$/u, '')}`;
}

/** `$NAME` reads an environment variable. Nothing else is expanded and no command is run. */
export function resolveValue(raw: string, env: Env): string | undefined {
  const match = ENV_REFERENCE.exec(raw);
  if (match === null) {
    return raw === '' ? undefined : raw;
  }
  const value = env[match.groups?.['name'] ?? ''];
  return value === undefined || value === '' ? undefined : value;
}

function readString(
  raw: Record<string, unknown>,
  key: string,
  env: Env,
  warnings: string[],
): string | undefined {
  const value = raw[key];
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'string') {
    warnings.push(`${PROVIDER_ID}: "${key}" must be a string; ignored`);
    return undefined;
  }
  if (value.startsWith('!')) {
    warnings.push(
      `${PROVIDER_ID}: "${key}" cannot run a command; use $NAME for an environment variable`,
    );
    return undefined;
  }
  const resolved = resolveValue(value, env);
  if (resolved === undefined && value !== '') {
    warnings.push(`${PROVIDER_ID}: "${key}" refers to an unset environment variable`);
  }
  return resolved;
}

function readFlag(raw: Record<string, unknown>, key: string, warnings: string[]): boolean {
  const value = raw[key];
  if (typeof value === 'boolean') {
    return value;
  }
  if (value !== undefined) {
    warnings.push(`${PROVIDER_ID}: "${key}" must be true or false; using false`);
  }
  return false;
}

function envValue(env: Env, name: string): string | undefined {
  const value = env[name];
  return value === undefined || value === '' ? undefined : value;
}

/** One half of a custom client: its name, its resolved value, and whether the user set it at all. */
type Half = {
  readonly name: string;
  readonly value: string | undefined;
  readonly present: boolean;
};

function problem(half: Half): string {
  return half.present ? `${half.name} does not resolve to a value` : `${half.name} is not set`;
}

/**
 * A complete pair; `undefined` only when the source sets neither half. A set half that is missing,
 * unresolved (`$NAME` unset, empty, `!` command) or not a string makes the pair an error: the
 * built-in client is never used in place of, or mixed with, a custom one the user asked for.
 */
function readPair(id: Half, secret: Half, source: ClientSource): ClientConfig | undefined {
  if (!id.present && !secret.present) {
    return undefined;
  }
  if (id.value !== undefined && secret.value !== undefined) {
    return { clientId: id.value, clientSecret: secret.value, source };
  }
  const problems = [id, secret].filter((half) => half.value === undefined);
  return {
    error: `${PROVIDER_ID}: incomplete custom OAuth client (${problems.map((half) => problem(half)).join('; ')}); set both or remove both`,
  };
}

/** Environment pair, else antigravity.json pair, else the built-in client. Halves never mix. */
function pickClient(raw: Record<string, unknown>, env: Env, warnings: string[]): ClientConfig {
  const envId = envValue(env, ENV_NAMES.clientId);
  const envSecret = envValue(env, ENV_NAMES.clientSecret);
  const client =
    readPair(
      { name: ENV_NAMES.clientId, value: envId, present: envId !== undefined },
      { name: ENV_NAMES.clientSecret, value: envSecret, present: envSecret !== undefined },
      'environment',
    ) ??
    readPair(
      {
        name: '"clientId"',
        value: readString(raw, 'clientId', env, warnings),
        present: raw['clientId'] !== undefined,
      },
      {
        name: '"clientSecret"',
        value: readString(raw, 'clientSecret', env, warnings),
        present: raw['clientSecret'] !== undefined,
      },
      'antigravity.json',
    ) ??
    publicClient();
  if ('error' in client) {
    warnings.push(client.error);
  }
  return client;
}

/** The first candidate that passes `validateBaseUrl`, else the default; a bad one adds a warning. */
function pickBaseUrl(
  candidates: ReadonlyArray<readonly [string | undefined, string]>,
  warnings: string[],
): string {
  let baseUrl = DEFAULT_BASE_URL;
  for (const [candidate, source] of candidates) {
    if (candidate !== undefined) {
      try {
        baseUrl = validateBaseUrl(candidate);
      } catch (error: unknown) {
        const reason = error instanceof Error ? error.message : String(error);
        warnings.push(`${reason} (${source}); using ${baseUrl}`);
      }
    }
  }
  return baseUrl;
}

/** Builds the config from parsed JSON (or nothing) and the environment. Env wins over the file. */
export function buildConfig(value: unknown, env: Env): LoadedJson<Config> {
  const warnings: string[] = [];
  let raw: Record<string, unknown> = {};
  if (isRecord(value)) {
    raw = value;
  } else if (value !== undefined) {
    warnings.push(`${PROVIDER_ID}: antigravity.json must hold a JSON object; using defaults`);
  }
  const config: Config = {
    baseUrl: pickBaseUrl(
      [
        [readString(raw, 'baseUrl', env, warnings), 'antigravity.json'],
        [env[ENV_NAMES.baseUrl], ENV_NAMES.baseUrl],
      ],
      warnings,
    ),
    client: pickClient(raw, env, warnings),
    projectId: readString(raw, 'projectId', env, warnings),
    runtimeModel:
      envValue(env, ENV_NAMES.runtimeModel) ?? readString(raw, 'runtimeModel', env, warnings),
    imageInput: readFlag(raw, 'imageInput', warnings),
  };
  return { config, warnings };
}

/** The loader reads `<agent dir>/antigravity.json`; a missing file gives the defaults plus env. */
export function createAntigravityConfigLoader(
  env: Env,
  path: () => string = () => agentConfigPath('antigravity.json'),
): (path?: string) => Promise<LoadedJson<Config>> {
  return createConfigLoader<Config>({
    name: PROVIDER_ID,
    defaultPath: path,
    parse: (value) => buildConfig(value, env),
    defaults: () => buildConfig(undefined, env).config,
  });
}
