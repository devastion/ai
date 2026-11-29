import { isRecord, isStrings } from '@devastion/pi-lib';

import type { ParserId } from './diagnostic.ts';
import { PARSER_IDS } from './diagnostic.ts';

export const BUILTIN_IDS = ['tsc', 'ruff', 'pyright'] as const;

export type CustomChecker = {
  readonly id: string;
  readonly match: readonly string[];
  readonly rootMarkers: readonly string[];
  readonly bin: string;
  readonly args: readonly string[];
  readonly parser: ParserId;
  readonly scope: 'files' | 'project';
  readonly timeoutMs: number;
};

const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const DEFAULT_CUSTOM_TIMEOUT_MS = 30_000;

export function positive(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined;
}

export function isNonEmptyStrings(value: unknown): value is string[] {
  return isStrings(value) && value.length > 0;
}

function isBareBin(value: unknown): value is string {
  return typeof value === 'string' && value !== '' && !/[\s/\\]/u.test(value);
}

function isParserId(value: unknown): value is ParserId {
  return typeof value === 'string' && (PARSER_IDS as readonly string[]).includes(value);
}

function isScope(value: unknown): value is CustomChecker['scope'] {
  return value === 'files' || value === 'project';
}

type CustomHead = Pick<CustomChecker, 'id' | 'match' | 'rootMarkers'>;
type CustomTail = Pick<CustomChecker, 'bin' | 'args' | 'parser' | 'scope' | 'timeoutMs'>;

function parseCustomHead(
  value: Readonly<Record<string, unknown>>,
  seen: readonly string[],
): CustomHead | string {
  const { id, match, rootMarkers } = value;
  if (typeof id !== 'string' || !KEBAB.test(id)) {
    return 'id must be kebab-case';
  }
  if ((BUILTIN_IDS as readonly string[]).includes(id) || seen.includes(id)) {
    return `id ${id} is a built-in id or a duplicate`;
  }
  if (!isNonEmptyStrings(match)) {
    return `custom checker ${id}: match must be a non-empty string array`;
  }
  if (!isNonEmptyStrings(rootMarkers)) {
    return `custom checker ${id}: rootMarkers must be a non-empty string array`;
  }
  return { id, match, rootMarkers };
}

function parseCustomTail(
  value: Readonly<Record<string, unknown>>,
  name: string,
): CustomTail | string {
  const { bin, args, parser, scope } = value;
  if (!isBareBin(bin)) {
    return `${name}: bin must be a bare binary name`;
  }
  if (!isStrings(args)) {
    return `${name}: args must be a string array`;
  }
  if (!isParserId(parser)) {
    return `${name}: parser must be one of ${PARSER_IDS.join(', ')}`;
  }
  if (!isScope(scope)) {
    return `${name}: scope must be files or project`;
  }
  return {
    bin,
    args,
    parser,
    scope,
    timeoutMs: positive(value['timeoutMs']) ?? DEFAULT_CUSTOM_TIMEOUT_MS,
  };
}

export function parseCustom(value: unknown, seen: readonly string[]): CustomChecker | string {
  if (!isRecord(value)) {
    return 'not an object';
  }
  const head = parseCustomHead(value, seen);
  if (typeof head === 'string') {
    return head;
  }
  const tail = parseCustomTail(value, `custom checker ${head.id}`);
  return typeof tail === 'string' ? tail : { ...head, ...tail };
}
