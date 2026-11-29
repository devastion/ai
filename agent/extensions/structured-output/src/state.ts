import { isRecord } from '@devastion/pi-lib';

import type { SchemaEntry } from './schemas.ts';

export const ENTRY_TYPE = 'structured-output:schema';
export const TOOL_NAME = 'structured_output';
export const MAX_ATTEMPTS = 3;

/** The schema the newest entry on the branch selected; `name` is undefined for "off". `undefined` when no entry exists. */
export function selectedFromBranch(
  entries: readonly unknown[],
): { readonly name: string | undefined; readonly path?: string } | undefined {
  for (const entry of entries.toReversed()) {
    if (isRecord(entry) && entry['type'] === 'custom' && entry['customType'] === ENTRY_TYPE) {
      const { data } = entry;
      const name = isRecord(data) ? data['name'] : undefined;
      const path = isRecord(data) ? data['path'] : undefined;
      if (typeof name !== 'string') {
        return { name: undefined };
      }
      return typeof path === 'string' ? { name, path } : { name };
    }
  }
  return undefined;
}

/** What one user run has seen. `schema` is undefined when no schema was selected for the run. */
export type Run = {
  readonly schema: string | undefined;
  /** The schema the run was started with; the tool validates against it. */
  readonly entry: SchemaEntry | undefined;
  attempts: number;
  reminded: boolean;
  result: { readonly value: unknown } | undefined;
};

export function beginRun(schema?: string, entry?: SchemaEntry): Run {
  return { schema, entry, attempts: 0, reminded: false, result: undefined };
}

export type SettleDecision = 'ok' | 'remind' | 'fail';

/** A result is final. Without one, remind once, unless the model already failed `MAX_ATTEMPTS` times. */
export function decideSettle(run: Run): SettleDecision {
  if (run.result !== undefined) {
    return 'ok';
  }
  return !run.reminded && run.attempts < MAX_ATTEMPTS ? 'remind' : 'fail';
}
