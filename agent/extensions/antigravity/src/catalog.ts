import { isRecord } from '@devastion/pi-lib';
import type {
  Api,
  FetchFunction,
  Model,
  ModelThinkingLevel,
  OAuthCredential,
  RefreshModelsContext,
  ThinkingLevelMap,
} from '@earendil-works/pi-ai';

import type { Config } from './config.ts';
import { callJson } from './http.ts';
import { API_ID, PROVIDER_ID } from './meta.ts';

type Level = 'minimal' | 'low' | 'medium' | 'high';

/** What the wire needs per model family. Every value here is UNVERIFIED until a live capture. */
export type Family = {
  readonly name: string;
  /** The id sent on the wire. */
  readonly runtimeId: string;
  /** Token budget per thinking level; absent means no thinking control. */
  readonly thinkingBudget: Readonly<Partial<Record<Level, number>>> | undefined;
  readonly contextWindow: number;
  readonly maxTokens: number;
};

const GEMINI_CONTEXT = 1_048_576;
const GEMINI_OUTPUT = 65_535;
const CLAUDE_CONTEXT = 200_000;
const CLAUDE_OUTPUT = 64_000;
const OSS_CONTEXT = 131_072;
const OSS_OUTPUT = 32_768;
const FALLBACK_CONTEXT = 128_000;
const FALLBACK_OUTPUT = 8192;
const GEMINI_BUDGETS = { minimal: 512, low: 1024, medium: 8192, high: 24_576 } as const;
const CLAUDE_BUDGETS = { minimal: 1024, low: 2048, medium: 8192, high: 16_384 } as const;

/** Catalog id to wire facts. Names, ids, limits and budgets are guesses until captured live. */
export const FAMILIES: Readonly<Record<string, Family>> = {
  'gemini-3-pro-high': {
    name: 'Gemini 3 Pro (High)',
    runtimeId: 'gemini-3-pro-high',
    thinkingBudget: GEMINI_BUDGETS,
    contextWindow: GEMINI_CONTEXT,
    maxTokens: GEMINI_OUTPUT,
  },
  'gemini-3-pro-low': {
    name: 'Gemini 3 Pro (Low)',
    runtimeId: 'gemini-3-pro-low',
    thinkingBudget: GEMINI_BUDGETS,
    contextWindow: GEMINI_CONTEXT,
    maxTokens: GEMINI_OUTPUT,
  },
  'gemini-3-flash': {
    name: 'Gemini 3 Flash',
    runtimeId: 'gemini-3-flash',
    thinkingBudget: GEMINI_BUDGETS,
    contextWindow: GEMINI_CONTEXT,
    maxTokens: GEMINI_OUTPUT,
  },
  'claude-sonnet-4-5': {
    name: 'Claude Sonnet 4.5',
    runtimeId: 'claude-sonnet-4-5',
    thinkingBudget: undefined,
    contextWindow: CLAUDE_CONTEXT,
    maxTokens: CLAUDE_OUTPUT,
  },
  'claude-sonnet-4-5-thinking': {
    name: 'Claude Sonnet 4.5 (Thinking)',
    runtimeId: 'claude-sonnet-4-5-thinking',
    thinkingBudget: CLAUDE_BUDGETS,
    contextWindow: CLAUDE_CONTEXT,
    maxTokens: CLAUDE_OUTPUT,
  },
  'claude-opus-4-5-thinking': {
    name: 'Claude Opus 4.5 (Thinking)',
    runtimeId: 'claude-opus-4-5-thinking',
    thinkingBudget: CLAUDE_BUDGETS,
    contextWindow: CLAUDE_CONTEXT,
    maxTokens: CLAUDE_OUTPUT,
  },
  'gpt-oss-120b-medium': {
    name: 'GPT-OSS 120B (Medium)',
    runtimeId: 'gpt-oss-120b-medium',
    thinkingBudget: undefined,
    contextWindow: OSS_CONTEXT,
    maxTokens: OSS_OUTPUT,
  },
};

const LEVELS: readonly Level[] = ['minimal', 'low', 'medium', 'high'];
/** Four hours. */
export const CATALOG_TTL_MS = 14_400_000;
const ZERO_COST = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

/** The id to send on the wire: the override, then the family table, then the catalog id. */
export function runtimeIdFor(modelId: string, config: Pick<Config, 'runtimeModel'>): string {
  return config.runtimeModel ?? FAMILIES[modelId]?.runtimeId ?? modelId;
}

function levelMap(family: Family | undefined): ThinkingLevelMap | undefined {
  const budgets = family?.thinkingBudget;
  if (budgets === undefined) {
    return undefined;
  }
  const map: Record<string, string | null> = {};
  for (const level of LEVELS) {
    const budget = budgets[level];
    // oxlint-disable-next-line unicorn/no-null -- a null entry marks the level unsupported
    map[level] = budget === undefined ? null : String(budget);
  }
  return map;
}

/** The thinking budget a model has for a (clamped) level, or undefined for none. */
export function budgetFor(
  model: Pick<Model<Api>, 'thinkingLevelMap'>,
  level: ModelThinkingLevel,
): number | undefined {
  const mapped = model.thinkingLevelMap?.[level];
  const budget = typeof mapped === 'string' ? Number(mapped) : Number.NaN;
  return Number.isFinite(budget) && budget > 0 ? budget : undefined;
}

type RemoteMeta = {
  readonly displayName?: string;
  readonly maxTokens?: number;
  readonly maxOutputTokens?: number;
};

function limits(
  family: Family | undefined,
  meta: RemoteMeta,
): { contextWindow: number; maxTokens: number } {
  return {
    contextWindow: family?.contextWindow ?? meta.maxTokens ?? FALLBACK_CONTEXT,
    maxTokens: family?.maxTokens ?? meta.maxOutputTokens ?? FALLBACK_OUTPUT,
  };
}

/** Builds one catalog model. A runtime id the table does not know gets no reasoning support. */
export function toModel(id: string, config: Config, meta: RemoteMeta = {}): Model<Api> {
  const family = FAMILIES[id];
  const map = levelMap(family);
  return {
    id,
    name: family?.name ?? meta.displayName ?? id,
    api: API_ID,
    provider: PROVIDER_ID,
    baseUrl: config.baseUrl,
    // Image input stays off until the wire format is captured live.
    input: config.imageInput ? ['text', 'image'] : ['text'],
    cost: { ...ZERO_COST },
    reasoning: map !== undefined,
    ...(map === undefined ? {} : { thinkingLevelMap: map }),
    ...limits(family, meta),
  };
}

/** The list shown before any fetch, and when nobody is logged in. Values are unverified. */
export function fallbackModels(config: Config): Array<Model<Api>> {
  return Object.keys(FAMILIES).map((id) => toModel(id, config));
}

export type CatalogDeps = {
  readonly fetch: FetchFunction;
  readonly config: () => Config;
  readonly env: () => Readonly<Record<string, string | undefined>>;
  readonly now: () => number;
};

function storedChat(context: RefreshModelsContext): Array<Model<Api>> {
  return (context.stored?.models ?? []).filter(
    (model): model is Model<Api> => model.type === undefined || model.type === 'chat',
  );
}

/** True when the stored catalog was checked less than the TTL ago. */
export function isFresh(checkedAt: number | undefined, now: number): boolean {
  return checkedAt !== undefined && now - checkedAt < CATALOG_TTL_MS;
}

function parseRemote(value: unknown): Array<[string, RemoteMeta]> {
  const models = isRecord(value) ? value['models'] : undefined;
  if (!isRecord(models)) {
    throw new Error(`${PROVIDER_ID}: unexpected model list response`);
  }
  return Object.entries(models).map(([id, raw]) => {
    const meta = isRecord(raw) ? raw : {};
    return [
      id,
      {
        ...(typeof meta['displayName'] === 'string' ? { displayName: meta['displayName'] } : {}),
        ...(typeof meta['maxTokens'] === 'number' ? { maxTokens: meta['maxTokens'] } : {}),
        ...(typeof meta['maxOutputTokens'] === 'number'
          ? { maxOutputTokens: meta['maxOutputTokens'] }
          : {}),
      },
    ];
  });
}

type Env = Readonly<Record<string, string | undefined>>;

function projectOf(
  credential: Record<string, unknown>,
  config: Config,
  env: Env,
): string | undefined {
  const { projectId: stored } = credential;
  return (
    config.projectId ??
    env['ANTIGRAVITY_PROJECT_ID'] ??
    (typeof stored === 'string' ? stored : undefined)
  );
}

async function fetchRemote(
  deps: CatalogDeps,
  context: RefreshModelsContext,
  credential: OAuthCredential,
): Promise<Array<Model<Api>>> {
  const config = deps.config();
  const project = projectOf(credential, config, deps.env());
  const remote = await callJson({
    fetch: deps.fetch,
    url: `${config.baseUrl}/v1internal:fetchAvailableModels`,
    token: credential.access,
    body: project === undefined ? {} : { project },
    signal: context.signal,
  });
  const entries = parseRemote(remote);
  if (entries.length === 0) {
    throw new Error(`${PROVIDER_ID}: the model list was empty`);
  }
  return entries.map(([id, meta]) => toModel(id, config, meta));
}

/**
 * Builds the `fetchModels` of `createProvider`. pi persists the result; this honors the stored
 * TTL (4 h), `force`, `allowNetwork` and the signal, and falls back to the built-in list when
 * nobody is logged in.
 */
export function createFetchModels(
  deps: CatalogDeps,
): (context: RefreshModelsContext) => Promise<ReadonlyArray<Model<Api>>> {
  return async (context) => {
    const { credential } = context;
    if (credential?.type !== 'oauth') {
      return fallbackModels(deps.config());
    }
    const stored = storedChat(context);
    const fresh = isFresh(context.stored?.checkedAt, deps.now()) && context.force !== true;
    if (!context.allowNetwork || (fresh && stored.length > 0)) {
      return stored.length > 0 ? stored : fallbackModels(deps.config());
    }
    const models = await fetchRemote(deps, context, credential);
    return models;
  };
}
