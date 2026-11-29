import { isRecord } from '@devastion/pi-lib';

import type { Annotation } from './list.ts';

export const ENTRY_TYPE = 'checkpoint:created';

function dataOf(entry: unknown): Record<string, unknown> | undefined {
  if (!isRecord(entry) || entry['type'] !== 'custom' || entry['customType'] !== ENTRY_TYPE) {
    return undefined;
  }
  const { data } = entry;
  return isRecord(data) ? data : undefined;
}

/** The tree of a `checkpoint:created` session entry, or `undefined` for any other entry. */
export function checkpointTree(entry: unknown): string | undefined {
  const tree = dataOf(entry)?.['tree'];
  return typeof tree === 'string' ? tree : undefined;
}

/** What the session log says about each snapshot, by tree. Later entries add to earlier ones. */
export function annotationsOf(entries: readonly unknown[]): Map<string, Annotation> {
  const map = new Map<string, Annotation>();
  for (const entry of entries) {
    const data = dataOf(entry);
    const tree = checkpointTree(entry);
    if (data !== undefined && tree !== undefined) {
      const { prompt, filesChanged, skipped } = data;
      map.set(tree, {
        ...map.get(tree),
        ...(typeof prompt === 'string' ? { prompt } : {}),
        ...(typeof filesChanged === 'number' ? { files: filesChanged } : {}),
        ...(Array.isArray(skipped)
          ? { skipped: skipped.filter((path): path is string => typeof path === 'string') }
          : {}),
      });
    }
  }
  return map;
}
