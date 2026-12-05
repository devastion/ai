import { createAssistantMessageEventStream } from '@earendil-works/pi-ai';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

// oxlint-disable-next-line import/no-default-export -- Pi extension entry point
export default function fakeProvider(pi: ExtensionAPI): void {
  pi.registerProvider('git-probe', {
    baseUrl: 'http://localhost',
    apiKey: 'fake',
    api: 'git-probe-api',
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
    streamSimple: (model, context) => {
      const stream = createAssistantMessageEventStream();
      const last = context.messages.at(-1);
      const input = JSON.stringify(last);
      const text = input.includes('Plan only the exact changes already staged') ? 'FAKE_COMMIT_RECEIVED' : 'FAKE_OTHER';
      const message = {
        role: 'assistant' as const,
        content: [{ type: 'text' as const, text }],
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
        stopReason: 'stop' as const,
        timestamp: Date.now(),
      };
      queueMicrotask(() => {
        stream.push({ type: 'done', reason: 'stop', message });
        stream.end();
      });
      return stream;
    },
  });
}
