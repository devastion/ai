import { isRecord } from '@devastion/pi-lib';
import type { FetchFunction } from '@earendil-works/pi-ai';

import { callJson } from './http.ts';
import { PROVIDER_ID } from './meta.ts';

export type ProjectInput = {
  readonly fetch: FetchFunction;
  readonly baseUrl: string;
  readonly token: string;
  readonly signal?: AbortSignal | undefined;
  /** `projectId` of antigravity.json. */
  readonly configured: string | undefined;
  /** `ANTIGRAVITY_PROJECT_ID`. */
  readonly fromEnv: string | undefined;
  /** The project stored with the credential at login. */
  readonly stored: string | undefined;
  /** Waits between polls of the onboarding operation. */
  readonly sleep?: (ms: number, signal: AbortSignal | undefined) => Promise<void>;
};

const POLL_INTERVAL_MS = 5000;
const MAX_POLLS = 12;
const FALLBACK_TIER = 'free-tier';
const METADATA = {
  ideType: 'IDE_UNSPECIFIED',
  platform: 'PLATFORM_UNSPECIFIED',
  pluginType: 'GEMINI',
};

function nonEmpty(value: string | undefined): string | undefined {
  return value === undefined || value === '' ? undefined : value;
}

function projectId(value: unknown): string | undefined {
  if (typeof value === 'string') {
    return nonEmpty(value);
  }
  return isRecord(value) && typeof value['id'] === 'string' ? nonEmpty(value['id']) : undefined;
}

function defaultTier(response: Record<string, unknown>): string {
  const tiers = Array.isArray(response['allowedTiers'])
    ? (response['allowedTiers'] as unknown[])
    : [];
  for (const tier of tiers) {
    if (isRecord(tier) && tier['isDefault'] === true && typeof tier['id'] === 'string') {
      return tier['id'];
    }
  }
  return FALLBACK_TIER;
}

async function defaultSleep(ms: number, signal: AbortSignal | undefined): Promise<void> {
  // oxlint-disable-next-line promise/avoid-new -- a timer that an abort signal can cut short has no promise-returning form
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new Error(`${PROVIDER_ID}: aborted`));
      },
      { once: true },
    );
  });
}

async function pollOperation(input: ProjectInput, name: string): Promise<string> {
  const sleep = input.sleep ?? defaultSleep;
  for (let attempt = 0; attempt < MAX_POLLS; attempt += 1) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- each poll waits for the previous one
    await sleep(POLL_INTERVAL_MS, input.signal);
    // oxlint-disable-next-line eslint/no-await-in-loop -- each poll waits for the previous one
    const operation = await callJson({
      fetch: input.fetch,
      url: `${input.baseUrl}/v1internal/${name}`,
      token: input.token,
      method: 'GET',
      signal: input.signal,
    });
    if (isRecord(operation) && operation['done'] === true) {
      const response = isRecord(operation['response']) ? operation['response'] : {};
      const id = projectId(response['cloudaicompanionProject']);
      if (id === undefined) {
        throw new Error(`${PROVIDER_ID}: onboarding finished without a project; set projectId`);
      }
      return id;
    }
  }
  throw new Error(`${PROVIDER_ID}: onboarding did not finish in time; try again or set projectId`);
}

async function discover(input: ProjectInput): Promise<string> {
  const loaded = await callJson({
    fetch: input.fetch,
    url: `${input.baseUrl}/v1internal:loadCodeAssist`,
    token: input.token,
    body: { metadata: METADATA },
    signal: input.signal,
  });
  if (!isRecord(loaded)) {
    throw new Error(`${PROVIDER_ID}: unexpected loadCodeAssist response`);
  }
  const existing = projectId(loaded['cloudaicompanionProject']);
  if (existing !== undefined && isRecord(loaded['currentTier'])) {
    return existing;
  }
  const started = await callJson({
    fetch: input.fetch,
    url: `${input.baseUrl}/v1internal:onboardUser`,
    token: input.token,
    body: { tierId: defaultTier(loaded), metadata: METADATA },
    signal: input.signal,
  });
  if (!isRecord(started)) {
    throw new Error(`${PROVIDER_ID}: unexpected onboardUser response`);
  }
  const immediate =
    started['done'] === true && isRecord(started['response'])
      ? projectId(started['response']['cloudaicompanionProject'])
      : undefined;
  if (immediate !== undefined) {
    return immediate;
  }
  if (typeof started['name'] !== 'string') {
    throw new TypeError(`${PROVIDER_ID}: onboarding returned no operation; set projectId`);
  }
  return pollOperation(input, started['name']);
}

/** Picks the project: config file, then `ANTIGRAVITY_PROJECT_ID`, then stored, then discovery. */
export async function resolveProject(input: ProjectInput): Promise<string> {
  return (
    nonEmpty(input.configured) ??
    nonEmpty(input.fromEnv) ??
    nonEmpty(input.stored) ??
    (await discover(input))
  );
}
