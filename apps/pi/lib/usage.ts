import type {
  ExtensionAPI,
  UsageRecord,
} from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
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

export function recordChildUsage(
  pi: Pick<ExtensionAPI, 'appendUsage'>,
  agent: string,
  message: unknown,
) {
  if (Check(childMessage, message)) {
    recordUsage(pi, 'subagent', message, agent);
  }
}
