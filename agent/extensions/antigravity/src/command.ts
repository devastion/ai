import type { SubcommandItem } from '@devastion/pi-lib';

import { decodeAuthKey } from './apikey.ts';
import type { AuthKey } from './apikey.ts';
import { describeClient } from './client.ts';
import type { Config } from './config.ts';
import { scrubSecrets } from './errors.ts';
import { LOGIN_COMMAND } from './meta.ts';
import type { State } from './provider.ts';

export const SUBCOMMANDS: readonly SubcommandItem[] = [
  { value: 'status', description: 'Show login, project, base URL, catalog and ToS state' },
  { value: 'refresh', description: 'Fetch the model list now and clear the ToS block' },
];

export const USAGE = 'Usage: /antigravity [status|refresh]';

export type Subcommand = 'status' | 'refresh' | 'usage';

export function parseSubcommand(argText: string): Subcommand {
  const word = argText.trim();
  if (word === '' || word === 'status') {
    return 'status';
  }
  return word === 'refresh' ? 'refresh' : 'usage';
}

const MS_PER_MINUTE = 60_000;

export type StatusInput = {
  readonly config: Config;
  readonly state: State;
  /** The `apiKey` pi resolved for the provider, or undefined when nobody is logged in. */
  readonly apiKey: string | undefined;
  readonly modelCount: number;
  readonly now: number;
};

function age(checkedAt: number | undefined, now: number): string {
  if (checkedAt === undefined) {
    return 'never fetched (built-in list)';
  }
  return `${Math.max(0, Math.round((now - checkedAt) / MS_PER_MINUTE))} min ago`;
}

function loginLine(key: AuthKey | undefined): string {
  return key === undefined
    ? `Login: not logged in; run ${LOGIN_COMMAND}`
    : `Login: ${key.email ?? 'signed in'}`;
}

function expiry(key: AuthKey | undefined): string {
  return key?.expires === undefined ? 'unknown' : new Date(key.expires).toISOString();
}

/** The status text. It names no token: only the e-mail, project and expiry are read from the key. */
export function formatStatus(input: StatusInput): string {
  const key = input.apiKey === undefined ? undefined : decodeAuthKey(input.apiKey);
  const lines = [
    loginLine(key),
    `Project: ${key?.projectId ?? input.config.projectId ?? 'not resolved yet'}`,
    `Token expires: ${expiry(key)}`,
    `Base URL: ${input.config.baseUrl}`,
    `OAuth client: ${describeClient(input.config.client)}`,
    `Catalog: ${input.modelCount} models, ${age(input.state.catalogCheckedAt, input.now)}`,
    `Runtime model override: ${input.config.runtimeModel ?? 'none'}`,
    `ToS block: ${input.state.tosBlocked ? 'ON (run /antigravity refresh)' : 'off'}`,
  ];
  return scrubSecrets(lines.join('\n'), key === undefined ? [] : [key.token]);
}
