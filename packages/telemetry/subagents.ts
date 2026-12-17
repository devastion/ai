import { subagentFinished, subagentStarted } from '@devastion/shared/events';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import type { Context } from '@opentelemetry/api';

import type { Telemetry } from './tracing.ts';
import { observe, startSubagent } from './tracing.ts';

const maximumDispatches = 128;

function field(
  data: unknown,
  key: 'id' | 'toolCallId' | 'outcome' | 'name',
): string | undefined {
  const value: unknown =
    data && typeof data === 'object'
      ? Object.getOwnPropertyDescriptor(data, key)?.value
      : undefined;
  return typeof value === 'string' && value.length > 0 && value.length <= 256
    ? value
    : undefined;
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
          active.set(
            id,
            startSubagent(
              telemetry,
              parent(field(data, 'toolCallId')),
              field(data, 'name'),
            ),
          );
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
          dispatch?.end(outcome);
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
