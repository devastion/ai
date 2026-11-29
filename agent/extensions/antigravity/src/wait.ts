/* oxlint-disable promise/avoid-new -- racing a callback, a pasted URL, a timer and an abort signal needs hand-built promises */
import type { ProviderAuthInteraction } from '@earendil-works/pi-ai';

import { REDIRECT_URI, sameState } from './callback.ts';
import type { CallbackResult } from './callback.ts';
import { scrubSecrets } from './errors.ts';
import { PROVIDER_ID } from './meta.ts';

export const LOGIN_TIMEOUT_MS = 300_000;

/** Returns the code of a callback; the state must match and no error may be set. */
export function checkCallback(result: CallbackResult, expectedState: string): string {
  // State first: an error or code from another sign-in says nothing about this one.
  if (!sameState(result.state, expectedState)) {
    throw new Error(`${PROVIDER_ID}: OAuth state mismatch; start the login again`);
  }
  if (result.error !== undefined) {
    throw new Error(`${PROVIDER_ID}: sign-in was refused (${scrubSecrets(result.error)})`);
  }
  if (result.code === undefined) {
    throw new Error(`${PROVIDER_ID}: the redirect carried no code`);
  }
  return result.code;
}

/** Takes the code from the pasted redirect URL; the state must match. */
export function parsePastedUrl(input: string, expectedState: string): string {
  const text = input.trim();
  if (!URL.canParse(text)) {
    throw new Error(`${PROVIDER_ID}: paste the full redirect URL, not just the code`);
  }
  const { searchParams } = new URL(text);
  return checkCallback(
    {
      code: searchParams.get('code') ?? undefined,
      state: searchParams.get('state') ?? undefined,
      error: searchParams.get('error') ?? undefined,
    },
    expectedState,
  );
}

/** Never settles: a cancelled prompt must neither win nor fail the race. */
const NEVER: Promise<never> = new Promise<never>(() => {
  // Intentionally empty.
});

async function readPasted(
  interaction: ProviderAuthInteraction,
  state: string,
  prompt: AbortController,
): Promise<string> {
  try {
    const value = await interaction.prompt({
      type: 'manual_code',
      message:
        'If the browser cannot reach pi (remote or headless machine), paste the full URL it was sent to here',
      placeholder: `${REDIRECT_URI}?state=…&code=…`,
      signal: prompt.signal,
    });
    return parsePastedUrl(value, state);
  } catch (error: unknown) {
    // The prompt is cancelled when the callback wins: that is not a failure.
    if (prompt.signal.aborted) {
      return NEVER;
    }
    throw error instanceof Error ? error : new Error(String(error));
  }
}

type Wait = {
  readonly interaction: ProviderAuthInteraction;
  readonly state: string;
  readonly callback: Promise<CallbackResult>;
  readonly timeoutMs: number;
};

async function fromCallback(wait: Wait): Promise<string> {
  return checkCallback(await wait.callback, wait.state);
}

/** Races the loopback callback, a pasted URL, the timeout and the abort signal. */
export async function waitForCode(wait: Wait): Promise<string> {
  const prompt = new AbortController();
  const { signal } = wait.interaction;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`${PROVIDER_ID}: login timed out after 5 minutes`));
    }, wait.timeoutMs);
  });
  const aborted = new Promise<never>((_resolve, reject) => {
    onAbort = () => {
      reject(new Error(`${PROVIDER_ID}: login cancelled`));
    };
    if (signal.aborted) {
      onAbort();
    }
    signal.addEventListener('abort', onAbort, { once: true });
  });
  try {
    return await Promise.race([
      fromCallback(wait),
      readPasted(wait.interaction, wait.state, prompt),
      timeout,
      aborted,
    ]);
  } finally {
    clearTimeout(timer);
    prompt.abort();
    if (onAbort !== undefined) {
      signal.removeEventListener('abort', onAbort);
    }
  }
}
