import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import { Value } from 'typebox/value';

const TOOL_SPAN = 'telemetry:tool-span';

const toolSpan = Type.Object({
  toolCallId: Type.String(),
  traceparent: Type.String(),
});

export function trackToolSpans(
  pi: Pick<ExtensionAPI, 'events' | 'on'>,
): (toolCallId: string) => string | undefined {
  const traceparents = new Map<string, string>();
  pi.events.on(TOOL_SPAN, (data) => {
    if (Value.Check(toolSpan, data)) {
      traceparents.set(data.toolCallId, data.traceparent);
    }
  });
  pi.on('tool_execution_end', (event) => {
    traceparents.delete(event.toolCallId);
  });
  return (toolCallId) => traceparents.get(toolCallId);
}
