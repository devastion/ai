import { setTimeout as sleep } from 'node:timers/promises';

export function logError(...args: unknown[]): void {
  // oxlint-disable-next-line no-console -- background loops have no UI handle; stderr is the only channel
  console.error(...args);
}

export function logWarn(...args: unknown[]): void {
  // oxlint-disable-next-line no-console -- background loops have no UI handle; stderr is the only channel
  console.warn(...args);
}

export function nonEmpty(value: string | null | undefined): value is string {
  return value !== undefined && value !== null && value !== '';
}

/** Waits `ms`, or less when `signal` aborts. Never rejects. */
export async function delay(ms: number, signal: AbortSignal): Promise<void> {
  try {
    await sleep(ms, undefined, { signal, ref: false });
  } catch {
    // Aborted: resolve early, like a finished wait.
  }
}
