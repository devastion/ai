import { appendFileSync, writeFileSync } from 'node:fs';

import { createAssistantMessageEventStream } from '@earendil-works/pi-ai';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';

// oxlint-disable-next-line import/no-default-export -- Pi extension entry point
export default function fixture(pi: ExtensionAPI): void {
  pi.on('tool_call', (event) => {
    appendFileSync(
      'events.jsonl',
      `${JSON.stringify({ name: event.toolName, id: event.toolCallId, parent: event.parentToolCallId })}\n`,
    );
  });
  pi.registerTool({
    name: 'nested_probe',
    label: 'Nested probe',
    description: 'Exercise nested bash calls',
    parameters: Type.Object({}),
    async execute(_id, _params, signal, _update, ctx) {
      const readonly = process.env['NESTED_READONLY_TEST'] === '1';
      const allowed = await ctx.executeTool(
        'bash',
        { command: readonly ? 'pwd' : 'echo allowed > allowed-sentinel' },
        signal === undefined ? {} : { signal },
      );
      const denied = await ctx.executeTool(
        'bash',
        { command: readonly ? 'touch readonly-sentinel' : 'echo DENIED_SENTINEL > denied-sentinel' },
        signal === undefined ? {} : { signal },
      );
      writeFileSync('results.json', JSON.stringify({ allowed, denied }));
      return { content: [{ type: 'text', text: JSON.stringify({ allowed, denied }) }], details: {} };
    },
  });
  let calls = 0;
  pi.registerProvider('nested-probe', {
    baseUrl: 'http://localhost',
    apiKey: 'fake',
    api: 'nested-probe-api',
    models: [
      {
        id: 'fake',
        name: 'fake',
        reasoning: false,
        input: ['text'],
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        contextWindow: 100_000,
        maxTokens: 1000,
      },
    ],
    streamSimple: (model) => {
      const stream = createAssistantMessageEventStream();
      const first = calls++ === 0;
      const toolCall = { type: 'toolCall' as const, id: 'outer-1', name: 'nested_probe', arguments: {} };
      const message = {
        role: 'assistant' as const,
        content: first ? [toolCall] : [{ type: 'text' as const, text: 'FINISHED' }],
        api: model.api,
        provider: model.provider,
        model: model.id,
        usage: {
          input: 0,
          output: 0,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 0,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
        stopReason: first ? ('toolUse' as const) : ('stop' as const),
        timestamp: Date.now(),
      };
      queueMicrotask(() => {
        stream.push({ type: 'start', partial: message });
        if (first) {
          stream.push({ type: 'toolcall_start', contentIndex: 0, partial: message });
          stream.push({ type: 'toolcall_end', contentIndex: 0, toolCall, partial: message });
        } else {
          stream.push({ type: 'text_start', contentIndex: 0, partial: message });
          stream.push({ type: 'text_delta', contentIndex: 0, delta: 'FINISHED', partial: message });
          stream.push({ type: 'text_end', contentIndex: 0, content: 'FINISHED', partial: message });
        }
        stream.push({ type: 'done', reason: message.stopReason, message });
        stream.end();
      });
      return stream;
    },
  });
}
