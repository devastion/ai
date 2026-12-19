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

export const providers = Object.keys(routerTargets) as Array<Provider>;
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

export function isProvider(value: string): value is Provider {
  return providers.includes(value as Provider);
}

export function isThinkingOverride(value: string): value is ThinkingOverride {
  return thinkingOverrides.includes(value as ThinkingOverride);
}

export function phaseForBranch(
  branch: readonly { type: string; customType?: string; data?: unknown }[],
  customType: string,
): Phase {
  for (const entry of branch.toReversed()) {
    if (
      entry.type === 'custom' &&
      entry.customType === customType &&
      entry.data === 'implement'
    )
      return 'implementation';
    if (
      entry.type === 'custom' &&
      entry.customType === customType &&
      entry.data === 'plan'
    )
      return 'planning';
  }
  return 'planning';
}

export function routeStateForBranch(
  branch: readonly { type: string; customType?: string; data?: unknown }[],
  customType: string,
): RouteState | undefined {
  for (const entry of branch.toReversed()) {
    if (
      entry.type !== 'custom' ||
      entry.customType !== customType ||
      !entry.data ||
      typeof entry.data !== 'object'
    )
      continue;
    const value = entry.data as Partial<RouteState>;
    const provider = value.provider;
    if (
      provider &&
      isProvider(provider) &&
      (value.phase === 'planning' || value.phase === 'implementation')
    ) {
      return {
        provider,
        phase: value.phase,
        ...(isThinkingOverride(value.selectedThinking ?? '') &&
        value.selectedThinking !== 'auto'
          ? { selectedThinking: value.selectedThinking }
          : {}),
        ...(value.escalated === true ? { escalated: true } : {}),
      };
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
  if (!last) return '';
  return typeof last.content === 'string'
    ? last.content
    : last.content
        .flatMap((block) => (block.type === 'text' ? [block.text] : []))
        .join('\n');
}

export function successUsage(
  branch: readonly {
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
  }[],
) {
  const totals = { requests: 0, input: 0, output: 0, tokens: 0, cost: 0 };
  for (const entry of branch) {
    if (
      entry.type !== 'message' ||
      entry.message?.role !== 'assistant' ||
      !entry.message.usage
    )
      continue;
    totals.requests++;
    totals.input += entry.message.usage.input;
    totals.output += entry.message.usage.output;
    totals.tokens += entry.message.usage.totalTokens;
    totals.cost += entry.message.usage.cost.total;
  }
  return totals;
}
