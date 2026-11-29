import { readFile } from 'node:fs/promises';

import type { ExtensionContext } from '@earendil-works/pi-coding-agent';

import { CAPTURE_ENTRY, readSummary } from './summary.ts';
import type { Summary } from './summary.ts';

export type CustomEntryData = { readonly customType: string; readonly data: unknown };

/** The custom entries on the current branch. */
export function branchEntries(ctx: ExtensionContext): CustomEntryData[] {
  return ctx.sessionManager
    .getBranch()
    .flatMap((entry) =>
      entry.type === 'custom' ? [{ customType: entry.customType, data: entry.data }] : [],
    );
}

/** The capture summaries on the current branch, oldest first. */
export function branchSummaries(ctx: ExtensionContext): Summary[] {
  return branchEntries(ctx).flatMap((entry) => {
    const summary = entry.customType === CAPTURE_ENTRY ? readSummary(entry.data) : undefined;
    return summary === undefined ? [] : [summary];
  });
}

/** The highest capture number in every entry of the session, all branches. */
export function highestCapture(ctx: ExtensionContext): number {
  const numbers = ctx.sessionManager.getEntries().flatMap((entry) => {
    const summary =
      entry.type === 'custom' && entry.customType === CAPTURE_ENTRY
        ? readSummary(entry.data)
        : undefined;
    return summary === undefined ? [] : [summary.n];
  });
  return Math.max(0, ...numbers);
}

export function safeJson(value: unknown): string | undefined {
  try {
    return JSON.stringify(value);
  } catch {
    return undefined;
  }
}

/** Reads a request file back; undefined when it is missing or not JSON. */
export async function readRequest(path: string | null): Promise<unknown> {
  if (path === null) {
    return undefined;
  }
  try {
    return JSON.parse(await readFile(path, 'utf8')) as unknown;
  } catch {
    return undefined;
  }
}
