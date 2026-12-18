import { subagentFinished, subagentStarted } from '@devastion/shared/events';
import { asRecord } from '@devastion/shared/json';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import type { Context } from '@opentelemetry/api';

import type { Telemetry } from './tracing.ts';
import { injectContext, observe, startSubagent } from './tracing.ts';
import type { UsageCounts } from './usage.ts';

const maximumDispatches = 128;

function property(data: unknown, key: string): unknown {
  return data && typeof data === 'object'
    ? Object.getOwnPropertyDescriptor(data, key)?.value
    : undefined;
}

function field(
  data: unknown,
  key: 'id' | 'toolCallId' | 'outcome' | 'name',
): string | undefined {
  const value = property(data, key);
  return typeof value === 'string' && value.length > 0 && value.length <= 256
    ? value
    : undefined;
}

function count(record: Record<string, unknown>, key: string) {
  const value = property(record, key);
  return typeof value === 'number' &&
    (key === 'total' ? Number.isFinite(value) : Number.isSafeInteger(value)) &&
    value >= 0
    ? value
    : undefined;
}

// The payload crosses the shared event bus, so read only well-formed totals.
function usageField(data: unknown): UsageCounts | undefined {
  const usage = asRecord(property(data, 'usage'));
  const cost = asRecord(property(usage, 'cost'));
  if (!usage || !cost) {
    return undefined;
  }
  const input = count(usage, 'input');
  const output = count(usage, 'output');
  const cacheRead = count(usage, 'cacheRead');
  const cacheWrite = count(usage, 'cacheWrite');
  const totalTokens = count(usage, 'totalTokens');
  const total = count(cost, 'total');
  if (
    input === undefined ||
    output === undefined ||
    cacheRead === undefined ||
    cacheWrite === undefined ||
    totalTokens === undefined ||
    total === undefined
  ) {
    return undefined;
  }
  return {
    input,
    output,
    cacheRead,
    cacheWrite,
    totalTokens,
    cost: {
      total,
      totalFromProvider: property(cost, 'totalFromProvider') === true,
    },
  };
}

export function observeSubagents(
  pi: Pick<ExtensionAPI, 'events'>,
  telemetry: Telemetry,
  parent: (toolCallId?: string) => Context,
) {
  const active = new Map<string, ReturnType<typeof startSubagent>>();
  const off = [
    pi.events.on(subagentStarted, (data) => {
      observe(() => {
        const id = field(data, 'id');
        if (id && !active.has(id) && active.size < maximumDispatches) {
          const dispatch = startSubagent(
            telemetry,
            parent(field(data, 'toolCallId')),
            field(data, 'name'),
          );
          active.set(id, dispatch);
          const carrier = asRecord(property(data, 'carrier'));
          if (carrier) {
            injectContext(dispatch.context, carrier);
          }
        }
      });
    }),
    pi.events.on(subagentFinished, (data) => {
      observe(() => {
        const id = field(data, 'id');
        const outcome = field(data, 'outcome');
        if (
          id &&
          (outcome === 'ok' || outcome === 'error' || outcome === 'cancelled')
        ) {
          const dispatch = active.get(id);
          active.delete(id);
          if (dispatch) {
            dispatch.end(
              outcome,
              observe(() => usageField(data)),
            );
          }
        }
      });
    }),
  ];
  return () => {
    for (const unsubscribe of off) {
      observe(unsubscribe);
    }
    for (const dispatch of active.values()) {
      dispatch.end('incomplete');
    }
    active.clear();
  };
}
