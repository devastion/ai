import { startModel } from '@devastion/telemetry/model';
import { sessionTelemetry } from '@devastion/telemetry/session';
import { observe } from '@devastion/telemetry/tracing';
import type {
  ExtensionAPI,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';

import { redact, redactData } from './secrets.ts';
import { recordUsage } from './usage.ts';

export async function requestText(
  pi: Pick<ExtensionAPI, 'appendUsage'>,
  ctx: Pick<ExtensionContext, 'modelRegistry' | 'sessionManager'>,
  model: NonNullable<ReturnType<ExtensionContext['modelRegistry']['find']>>,
  options: {
    extension: 'commit' | 'predict';
    systemPrompt: string;
    content: object;
    signal: AbortSignal;
    maxTokens: number;
  },
) {
  const { extension, systemPrompt, content, signal, maxTokens } = options;
  const telemetry = sessionTelemetry(ctx.sessionManager);
  const activity =
    telemetry && startModel(telemetry, model.id, undefined, extension);
  try {
    const answer = await ctx.modelRegistry
      .streamSimple(
        model,
        {
          systemPrompt: redact(systemPrompt),
          messages: [
            {
              role: 'user',
              content: JSON.stringify(redactData(content)),
              timestamp: Date.now(),
            },
          ],
        },
        { signal, maxTokens, maxRetries: 0, cacheRetention: 'none' },
      )
      .result();
    observe(() => activity?.end(signal.aborted ? 'cancelled' : answer));
    recordUsage(pi, 'extension', answer, extension);
    return answer.stopReason === 'stop'
      ? answer.content
          .flatMap((part) => (part.type === 'text' ? [part.text] : []))
          .join('')
      : undefined;
  } catch (error) {
    observe(() => activity?.end(signal.aborted ? 'cancelled' : 'error'));
    throw error;
  }
}

export function recentConversation(ctx: ExtensionContext) {
  const excerpts: Array<{ role: 'user' | 'assistant'; text: string }> = [];
  const branch = ctx.sessionManager.getBranch();
  let remaining = 4000;

  for (
    let index = branch.length - 1;
    index >= 0 && excerpts.length < 6 && remaining > 0;
    index--
  ) {
    const entry = branch[index];
    if (entry?.type !== 'message') {
      continue;
    }
    const { message } = entry;
    if (message.role !== 'user' && message.role !== 'assistant') {
      continue;
    }
    const { role, content } = message;
    const plainText =
      typeof content === 'string'
        ? content
        : content
            .flatMap((part) => (part.type === 'text' ? [part.text] : []))
            .join('\n');
    const text = redact(plainText).trim().slice(-remaining);
    if (!text) {
      continue;
    }
    excerpts.push({ role, text });
    remaining -= text.length;
  }

  return excerpts.toReversed();
}
