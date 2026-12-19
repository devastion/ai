import { startModel } from '@devastion/telemetry/model';
import type { ModelExtension } from '@devastion/telemetry/model';
import { sessionTelemetry } from '@devastion/telemetry/session';
import { observe } from '@devastion/telemetry/tracing';
import type { AssistantMessage } from '@earendil-works/pi-ai';
import type {
  EventBus,
  ExtensionAPI,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';

import { redactData, sessionMask } from './secrets.ts';
import { recordUsage } from './usage.ts';

// Records an extension's own model call as a `pi.model.generate` operation,
// like the agent's turns, so it shows in /stats, /runs and exported traces.
export async function traceModel(
  ctx: Pick<ExtensionContext, 'sessionManager'>,
  modelId: string,
  extension: ModelExtension,
  signal: AbortSignal,
  request: () => Promise<AssistantMessage>,
) {
  const telemetry = sessionTelemetry(ctx.sessionManager);
  const activity =
    telemetry && startModel(telemetry, modelId, undefined, extension);
  try {
    const answer = await request();
    observe(() => activity?.end(signal.aborted ? 'cancelled' : answer));
    return answer;
  } catch (error) {
    observe(() => activity?.end(signal.aborted ? 'cancelled' : 'error'));
    throw error;
  }
}

export async function requestText(
  pi: Pick<ExtensionAPI, 'appendUsage' | 'events'>,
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
  const { mask } = sessionMask(pi.events);
  const answer = await traceModel(ctx, model.id, extension, signal, () =>
    ctx.modelRegistry
      .streamSimple(
        model,
        {
          systemPrompt: mask(systemPrompt),
          messages: [
            {
              role: 'user',
              content: JSON.stringify(redactData(content, mask)),
              timestamp: Date.now(),
            },
          ],
        },
        { signal, maxTokens, maxRetries: 0, cacheRetention: 'none' },
      )
      .result(),
  );
  recordUsage(pi, 'extension', answer, extension);
  return answer.stopReason === 'stop'
    ? answer.content
        .flatMap((part) => (part.type === 'text' ? [part.text] : []))
        .join('')
    : undefined;
}

export function recentConversation(
  ctx: Pick<ExtensionContext, 'sessionManager'>,
  events: EventBus,
  { chars = 4000, messages = 6 }: { chars?: number; messages?: number } = {},
) {
  const { mask } = sessionMask(events);
  const excerpts: Array<{ role: 'user' | 'assistant'; text: string }> = [];
  const branch = ctx.sessionManager.getBranch();
  let remaining = chars;

  for (
    let index = branch.length - 1;
    index >= 0 && excerpts.length < messages && remaining > 0;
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
    // redactData rejoins text parts first, so a secret split across parts is
    // still masked.
    const parts =
      typeof content === 'string'
        ? [content]
        : redactData(
            {
              content: content.flatMap((part) =>
                part.type === 'text' ? [part] : [],
              ),
            },
            mask,
          ).content.map(({ text }) => text);
    const text = mask(parts.join('\n')).trim().slice(-remaining);
    if (!text) {
      continue;
    }
    excerpts.push({ role, text });
    remaining -= text.length;
  }

  return excerpts.toReversed();
}
