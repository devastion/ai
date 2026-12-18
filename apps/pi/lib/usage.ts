import type { DispatchEnd } from '@devastion/shared/events';
import type {
  ExtensionAPI,
  UsageRecord,
} from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import type { Static } from 'typebox';
import { Check } from 'typebox/value';

const tokens = Type.Integer({ minimum: 0 });
const amount = Type.Number({ minimum: 0 });
const counts = {
  input: tokens,
  output: tokens,
  cacheRead: tokens,
  cacheWrite: tokens,
};
const name = Type.String({
  minLength: 1,
  maxLength: 512,
  pattern: String.raw`^\S+$`,
});
const childMessage = Type.Object({
  provider: name,
  model: name,
  responseModel: Type.Optional(name),
  usage: Type.Object({
    ...counts,
    totalTokens: tokens,
    cacheWrite1h: Type.Optional(tokens),
    reasoning: Type.Optional(tokens),
    imageOutput: Type.Optional(tokens),
    cost: Type.Object({
      input: amount,
      output: amount,
      cacheRead: amount,
      cacheWrite: amount,
      total: amount,
      totalFromProvider: Type.Optional(Type.Boolean()),
    }),
  }),
});

export function recordUsage(
  pi: Pick<ExtensionAPI, 'appendUsage'>,
  kind: string,
  message: Pick<UsageRecord, 'provider' | 'model' | 'usage'> & {
    responseModel?: string;
  },
  note?: string,
) {
  const { provider, usage } = message;
  const model = message.responseModel ?? message.model;
  if (usage.totalTokens || usage.cost.total) {
    pi.appendUsage({ kind, provider, model, usage, note });
  }
}

type ChildUsage = Static<typeof childMessage>['usage'];
export type UsageTotals = NonNullable<DispatchEnd['usage']>;

export function recordChildUsage(
  pi: Pick<ExtensionAPI, 'appendUsage'>,
  agent: string,
  message: unknown,
  compaction = false,
): ChildUsage | undefined {
  if (compaction) {
    // Pi emits no model identity for compactions. Count them only in the dispatch.
    return Check(childMessage.properties.usage, message) ? message : undefined;
  }
  if (!Check(childMessage, message)) {
    return undefined;
  }
  try {
    recordUsage(pi, 'subagent', message, agent);
  } catch {
    // The parent ledger is best-effort; retain the dispatch totals and answer.
  }
  return message.usage;
}

// A sum is provider-reported only when every priced part of it was; an
// unpriced part (zero and not reported) adds nothing and does not count.
export function addUsage(
  total: UsageTotals | undefined,
  usage: ChildUsage | undefined,
): UsageTotals | undefined {
  if (!usage) {
    return total;
  }
  const unpriced = (cost: { total: number; totalFromProvider?: boolean }) =>
    cost.total === 0 && !cost.totalFromProvider;
  const fromProvider = usage.cost.totalFromProvider === true;
  let reported = fromProvider;
  if (total && !unpriced(total.cost)) {
    reported = unpriced(usage.cost)
      ? total.cost.totalFromProvider
      : total.cost.totalFromProvider && fromProvider;
  }
  return {
    input: (total?.input ?? 0) + usage.input,
    output: (total?.output ?? 0) + usage.output,
    cacheRead: (total?.cacheRead ?? 0) + usage.cacheRead,
    cacheWrite: (total?.cacheWrite ?? 0) + usage.cacheWrite,
    totalTokens: (total?.totalTokens ?? 0) + usage.totalTokens,
    cost: {
      total: (total?.cost.total ?? 0) + usage.cost.total,
      totalFromProvider: reported,
    },
  };
}
