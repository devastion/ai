/** Pure readers over session entries and pi's usage and settings objects. */
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path';

import type { Tone } from './colors.ts';
import { toneByCache } from './format.ts';
import { DEFAULT_RESERVE_TOKENS } from './thresholds.ts';

const PERCENT = 100;

/** The part of a session entry that is read here. A pi `SessionEntry` fits. */
export type EntryLike = { readonly type: string; readonly message?: unknown };

type Dict = Readonly<Record<string, unknown>>;

function isDict(value: unknown): value is Dict {
  return typeof value === 'object' && value !== null;
}

function numberAt(source: unknown, key: string): number {
  const value = isDict(source) ? source[key] : undefined;
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function messages(entries: readonly EntryLike[]): Dict[] {
  return entries.flatMap((entry) =>
    entry.type === 'message' && isDict(entry.message) ? [entry.message] : [],
  );
}

function assistantUsages(entries: readonly EntryLike[]): unknown[] {
  return messages(entries)
    .filter((message) => message['role'] === 'assistant')
    .map((message) => message['usage']);
}

/** Sum of `usage.cost.total` over every assistant message on the branch. */
export function branchCost(entries: readonly EntryLike[]): number {
  return assistantUsages(entries).reduce<number>((sum, usage) => {
    const cost = isDict(usage) ? usage['cost'] : undefined;
    return sum + numberAt(cost, 'total');
  }, 0);
}

export type TokenTotals = { readonly input: number; readonly output: number };

/** Sum of `usage.input` and `usage.output` over every assistant message on the branch. */
export function branchTokens(entries: readonly EntryLike[]): TokenTotals {
  return assistantUsages(entries).reduce<TokenTotals>(
    (sum, usage) => ({
      input: sum.input + numberAt(usage, 'input'),
      output: sum.output + numberAt(usage, 'output'),
    }),
    { input: 0, output: 0 },
  );
}

export type CacheRate = { readonly percent: number; readonly tone: Tone };

function usageCacheRate(usage: unknown): CacheRate | undefined {
  const read = numberAt(usage, 'cacheRead');
  const total = numberAt(usage, 'input') + read + numberAt(usage, 'cacheWrite');
  if (total <= 0) {
    return undefined;
  }
  const percent = Math.round((read / total) * PERCENT);
  return { percent, tone: toneByCache(percent) };
}

/** `cacheRead / (input + cacheRead + cacheWrite)` of the last assistant message; hidden at 0. */
export function cacheRate(entries: readonly EntryLike[]): CacheRate | undefined {
  return usageCacheRate(assistantUsages(entries).at(-1));
}

/** Read the three usage items together without repeatedly extracting branch messages. */
export function branchUsage(entries: readonly EntryLike[]): {
  readonly cost: number;
  readonly tokens: TokenTotals;
  readonly cache: CacheRate | undefined;
} {
  let cost = 0;
  let input = 0;
  let output = 0;
  let lastUsage: unknown;
  for (const entry of entries) {
    if (
      entry.type === 'message' &&
      isDict(entry.message) &&
      entry.message['role'] === 'assistant'
    ) {
      const { usage } = entry.message;
      const usageCost = isDict(usage) ? usage['cost'] : undefined;
      cost += numberAt(usageCost, 'total');
      input += numberAt(usage, 'input');
      output += numberAt(usage, 'output');
      lastUsage = usage;
    }
  }
  return { cost, tokens: { input, output }, cache: usageCacheRate(lastUsage) };
}

/** The slice of pi's settings that sets the compaction point. */
export type CompactionSettingsLike = {
  readonly compaction?: {
    readonly enabled?: boolean | undefined;
    readonly reserveTokens?: number | undefined;
    readonly modelOverrides?:
      | Readonly<Record<string, { readonly reserveTokens?: number | undefined } | undefined>>
      | undefined;
  };
};

/** Reserve for this model, or `undefined` when compaction is off. */
function overrideReserve(
  compaction: CompactionSettingsLike['compaction'],
  model: { readonly provider: string; readonly id: string } | undefined,
): number | undefined {
  const key = model === undefined ? '' : `${model.provider}/${model.id}`;
  return compaction?.modelOverrides?.[key]?.reserveTokens;
}

export function reserveTokens(
  settings: CompactionSettingsLike | undefined,
  model: { readonly provider: string; readonly id: string } | undefined,
): number | undefined {
  const compaction = settings?.compaction;
  if (compaction?.enabled === false) {
    return undefined;
  }
  return overrideReserve(compaction, model) ?? compaction?.reserveTokens ?? DEFAULT_RESERVE_TOKENS;
}

export type ContextInfo = {
  /** `undefined` when pi cannot tell, for example right after compaction. */
  readonly used: number | undefined;
  readonly window: number;
  readonly reserve: number | undefined;
};

/** VERIFIED (1.7.0 `ContextUsage`): `{ tokens: number | null, contextWindow, percent }`, or undefined. */
export function contextInfo(
  usage: { readonly tokens: number | null; readonly contextWindow: number } | undefined,
  settings: CompactionSettingsLike | undefined,
  model: { readonly provider: string; readonly id: string } | undefined,
): ContextInfo | undefined {
  if (usage === undefined || !(usage.contextWindow > 0)) {
    return undefined;
  }
  return {
    used: usage.tokens ?? undefined,
    window: usage.contextWindow,
    reserve: reserveTokens(settings, model),
  };
}

/**
 * Project skill directories: `<cwd>/<configDir>/skills/`, and `.agents/skills/` in the cwd and in
 * every parent up to the repository root. Without a repository root only the cwd counts.
 */
export function skillRoots(
  cwd: string,
  repoRoot: string | undefined,
  configDirName: string,
): string[] {
  const roots = [join(cwd, configDirName, 'skills')];
  let dir = cwd;
  for (;;) {
    roots.push(join(dir, '.agents', 'skills'));
    const parent = dirname(dir);
    if (repoRoot === undefined || dir === repoRoot || parent === dir) {
      break;
    }
    dir = parent;
  }
  return roots;
}

/** The resolved path when `raw` is a `SKILL.md` under one of the roots. Symlinks are not followed. */
export function projectSkillPath(
  raw: string,
  cwd: string,
  roots: readonly string[],
): string | undefined {
  const file = isAbsolute(raw) ? resolve(raw) : resolve(cwd, raw);
  if (basename(file) !== 'SKILL.md') {
    return undefined;
  }
  return roots.some((root) => file.startsWith(root + sep)) ? file : undefined;
}

export function skillName(path: string): string {
  return basename(dirname(path));
}

/** `[id, path]` of a `read` tool call part of an assistant message. */
function readCall(part: unknown): readonly [string, string] | undefined {
  if (!isDict(part) || part['name'] !== 'read' || typeof part['id'] !== 'string') {
    return undefined;
  }
  const args = part['arguments'];
  const path = isDict(args) ? args['path'] : undefined;
  return typeof path === 'string' ? [part['id'], path] : undefined;
}

function partsOf(message: Dict): readonly unknown[] {
  const content = message['role'] === 'assistant' ? message['content'] : undefined;
  return Array.isArray(content) ? (content as readonly unknown[]) : [];
}

function readCalls(entries: readonly EntryLike[]): Map<string, string> {
  const calls = messages(entries)
    .flatMap((message) => partsOf(message))
    .map((part) => readCall(part))
    .filter((call) => call !== undefined);
  return new Map(calls);
}

/** Paths of project `SKILL.md` files that `read` returned without error, in read order, unique. */
export function skillsRead(
  entries: readonly EntryLike[],
  cwd: string,
  roots: readonly string[],
): string[] {
  const calls = readCalls(entries);
  const found = new Set<string>();
  for (const message of messages(entries)) {
    const id = message['toolCallId'];
    const raw = typeof id === 'string' ? calls.get(id) : undefined;
    if (message['role'] === 'toolResult' && message['isError'] === false && raw !== undefined) {
      const path = projectSkillPath(raw, cwd, roots);
      if (path !== undefined) {
        found.add(path);
      }
    }
  }
  return [...found];
}
