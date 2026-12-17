import { SpanKind } from '@opentelemetry/api';
import type { Context } from '@opentelemetry/api';

import { observe, outcomeKey } from './tracing.ts';
import type { Outcome, RunTokens, Telemetry } from './tracing.ts';
import { observedCost, observedTokens, safeName } from './usage.ts';
import type { Assistant, Cost } from './usage.ts';

function modelOutcome({ stopReason }: Assistant): Outcome {
  if (stopReason === 'error') {
    return 'error';
  }
  return stopReason === 'aborted' ? 'cancelled' : 'ok';
}

function tokenAttributes(tokens: RunTokens) {
  if (!Object.values(tokens).some(Boolean)) {
    return undefined;
  }
  const { input, output, cache_read: read, cache_write: write, total } = tokens;
  return {
    'gen_ai.usage.input_tokens':
      input !== undefined && read !== undefined && write !== undefined
        ? input + read + write
        : undefined,
    'gen_ai.usage.output_tokens': output,
    'gen_ai.usage.cache_read.input_tokens': read,
    'gen_ai.usage.cache_creation.input_tokens': write,
    'pi.usage.total_tokens': total || undefined,
  };
}

export type ModelExtension = 'btw' | 'commit' | 'predict';

export function startModel(
  telemetry: Telemetry,
  modelId?: string,
  parent?: Context,
  extension?: ModelExtension,
) {
  const activity = observe(() =>
    telemetry.start('pi.model.generate', parent, {
      kind: SpanKind.CLIENT,
      attributes: {
        'gen_ai.request.model': safeName(modelId),
        'pi.extension.name': extension,
      },
    }),
  );
  if (!activity) {
    return undefined;
  }
  const { context } = activity;
  return {
    finishLocal(message: Assistant, time: number) {
      activity.finishLocal?.(
        modelOutcome(message),
        time,
        observedTokens(message.usage),
      );
    },
    end(
      result: Assistant | Outcome,
      time?: number,
      addCost?: (cost: Cost) => void,
    ) {
      const outcome =
        typeof result === 'string' ? result : modelOutcome(result);
      const tokens =
        typeof result === 'string' ? undefined : observedTokens(result.usage);
      activity.end(
        outcome,
        (seconds, span) => {
          const { modelDuration, modelTokens } = telemetry.metrics;
          modelDuration.record(seconds, { [outcomeKey]: outcome }, context);
          if (typeof result === 'string' || !tokens) {
            return;
          }
          const cost = observedCost(result.usage);
          if (cost) {
            addCost?.(cost);
          }
          span.setAttributes({
            'gen_ai.operation.name': 'chat',
            'gen_ai.provider.name': safeName(result.provider),
            'gen_ai.response.model': safeName(result.model),
            'gen_ai.response.finish_reasons': [result.stopReason],
            'pi.cost.usd': cost?.value,
            'pi.cost.source': cost?.source,
            ...tokenAttributes(tokens),
          });
          for (const [type, value] of Object.entries(tokens)) {
            if (value) {
              modelTokens.add(value, { 'pi.token.type': type }, context);
            }
          }
        },
        time,
        tokens,
        typeof result === 'string'
          ? undefined
          : {
              provider: safeName(result.provider),
              model: safeName(result.model),
              cost: observedCost(result.usage)?.value,
              source: observedCost(result.usage)?.source,
            },
      );
    },
  };
}
