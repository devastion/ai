import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { asRecord } from '@devastion/shared/json';
import type { ModelRouteRequest } from '@earendil-works/pi-coding-agent';

import { routerTargets } from '../config/models.ts';

export type Provider = keyof typeof routerTargets;
export type Phase = 'planning' | 'implementation';
export type ThinkingOverride =
  | 'auto'
  | 'off'
  | 'minimal'
  | 'low'
  | 'medium'
  | 'high'
  | 'xhigh'
  | 'max';
export interface RouteState {
  provider: Provider;
  phase: Phase;
  selectedThinking?: ThinkingOverride;
  escalated?: boolean;
}

export const thinkingOverrides: Array<ThinkingOverride> = [
  'auto',
  'off',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
];
export const readOnlyTools = new Set(['read', 'grep', 'find', 'ls']);

// Research tools count as read-only only when this repository's own
// extensions registered them; a same-named tool from elsewhere stays blocked.
const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const researchOwners: Readonly<Record<string, string>> = {
  web_search: 'domains/research/extensions/web.ts',
  web_fetch: 'domains/research/extensions/web.ts',
  github: 'domains/research/extensions/web.ts',
  context_search: 'apps/pi/extensions/context.ts',
  context_get: 'apps/pi/extensions/context.ts',
};
export const readOnlyToolNames = [
  ...readOnlyTools,
  ...Object.keys(researchOwners),
];

function realOrUndefined(path: string): string | undefined {
  try {
    return realpathSync(path);
  } catch {
    return undefined;
  }
}

export function isReadOnlyTool(
  name: string,
  sourceInfo: { source: string; path?: string | undefined } | undefined,
  root = repoRoot,
): boolean {
  if (!sourceInfo) {
    return false;
  }
  if (readOnlyTools.has(name)) {
    return sourceInfo.source === 'builtin';
  }
  const owner = researchOwners[name];
  if (!owner || !sourceInfo.path || sourceInfo.source === 'builtin') {
    return false;
  }
  const actual = realOrUndefined(sourceInfo.path);
  return actual !== undefined && actual === realOrUndefined(join(root, owner));
}

export function isProvider(value: string): value is Provider {
  return Object.hasOwn(routerTargets, value);
}

export function isThinkingOverride(value: string): value is ThinkingOverride {
  return thinkingOverrides.some((override) => override === value);
}

export function phaseForBranch(
  branch: ReadonlyArray<{ type: string; customType?: string; data?: unknown }>,
  customType: string,
): Phase {
  for (const entry of branch.toReversed()) {
    if (
      entry.type === 'custom' &&
      entry.customType === customType &&
      entry.data === 'implement'
    ) {
      return 'implementation';
    }
    if (
      entry.type === 'custom' &&
      entry.customType === customType &&
      entry.data === 'plan'
    ) {
      return 'planning';
    }
  }
  return 'planning';
}

export function pinnedPhaseForBranch(
  branch: ReadonlyArray<{ type: string; customType?: string; data?: unknown }>,
  customType: string,
): Phase | undefined {
  const entry = branch.findLast(
    (item) => item.type === 'custom' && item.customType === customType,
  );
  if (entry?.data === 'plan') {
    return 'planning';
  }
  if (entry?.data === 'implement') {
    return 'implementation';
  }
  return undefined;
}

// Stored data is untrusted: every field is checked before it becomes state.
function routeStateOf(data: unknown): RouteState | undefined {
  const value = asRecord(data);
  if (!value) {
    return undefined;
  }
  const { provider, phase, selectedThinking, escalated } = value;
  if (typeof provider !== 'string' || !isProvider(provider)) {
    return undefined;
  }
  if (phase !== 'planning' && phase !== 'implementation') {
    return undefined;
  }
  const thinking =
    typeof selectedThinking === 'string' &&
    isThinkingOverride(selectedThinking) &&
    selectedThinking !== 'auto'
      ? selectedThinking
      : undefined;
  return {
    provider,
    phase,
    ...(thinking ? { selectedThinking: thinking } : null),
    ...(escalated === true ? { escalated: true } : null),
  };
}

export function routeStateForBranch(
  branch: ReadonlyArray<{ type: string; customType?: string; data?: unknown }>,
  customType: string,
): RouteState | undefined {
  for (const entry of branch.toReversed()) {
    if (entry.type !== 'custom' || entry.customType !== customType) {
      continue;
    }
    const state = routeStateOf(entry.data);
    if (state) {
      return state;
    }
  }
  return undefined;
}

export function classifyTask(text: string): 'simple' | 'complex' {
  const normalized = text.toLowerCase();
  const complex =
    /\b(refactor|redesign|architecture|architect|migration|security|concurrency|performance|root cause|debug|implement|build|create|add|change|update|fix|feature|multiple|cross-cutting|tests?|code|repository|repo)\b/u.test(
      normalized,
    ) || text.length > 700;
  return complex ? 'complex' : 'simple';
}

export function editedThisTurn(
  messages: ModelRouteRequest['messages'],
): boolean {
  const lastUser = messages.findLastIndex((message) => message.role === 'user');
  return messages
    .slice(lastUser + 1)
    .some(
      (message) =>
        message.role === 'toolResult' &&
        !message.isError &&
        (message.toolName === 'edit' || message.toolName === 'write'),
    );
}

export function isNewTask(text: string): boolean {
  return !/^\s*(?:also|and|then|continue|keep going|what about|can you also|now)\b/iu.test(
    text,
  );
}

export function userText(messages: ModelRouteRequest['messages']): string {
  const last = messages.findLast((message) => message.role === 'user');
  if (!last) {
    return '';
  }
  return typeof last.content === 'string'
    ? last.content
    : last.content
        .flatMap((block) => (block.type === 'text' ? [block.text] : []))
        .join('\n');
}

export function successUsage(
  branch: ReadonlyArray<{
    type: string;
    message?: {
      role: string;
      usage?: {
        input: number;
        output: number;
        totalTokens: number;
        cost: { total: number };
      };
      model?: string;
      provider?: string;
    };
  }>,
) {
  const totals = { requests: 0, input: 0, output: 0, tokens: 0, cost: 0 };
  for (const entry of branch) {
    if (
      entry.type !== 'message' ||
      entry.message?.role !== 'assistant' ||
      !entry.message.usage
    ) {
      continue;
    }
    totals.requests++;
    totals.input += entry.message.usage.input;
    totals.output += entry.message.usage.output;
    totals.tokens += entry.message.usage.totalTokens;
    totals.cost += entry.message.usage.cost.total;
  }
  return totals;
}
