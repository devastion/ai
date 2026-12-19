import { createEventBus } from '@earendil-works/pi-coding-agent';
import { expect, test } from 'vitest';

import { recentConversation, requestText } from '../../lib/model.ts';
import { installMask } from '../../lib/secrets.ts';

type ExcerptContext = Parameters<typeof recentConversation>[0];
type RequestContext = Parameters<typeof requestText>[1];
type RequestModel = Parameters<typeof requestText>[2];

// Partial fakes: each helper reads only the fields the fake provides.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion
const fake = <T>(value: object): T => value as T;

const sentinel = 'SYNTHETIC_VALUE';
const exactMarker = /\[REDACTED:EXACT\]/u;

function assistantBranch(...parts: Array<string>) {
  return fake<ExcerptContext>({
    sessionManager: {
      getBranch: () => [
        {
          type: 'message',
          message: {
            role: 'assistant',
            content: parts.map((text) => ({ type: 'text', text })),
          },
        },
      ],
    },
  });
}

function recordingModel() {
  const requests: Array<{ systemPrompt?: string; content: string }> = [];
  const modelRegistry = {
    streamSimple(
      _model: unknown,
      context: {
        systemPrompt?: string;
        messages: Array<{ content: string }>;
      },
    ) {
      requests.push({
        systemPrompt: context.systemPrompt,
        content: context.messages[0]?.content ?? '',
      });
      return {
        result: async () => ({
          role: 'assistant',
          stopReason: 'stop',
          content: [{ type: 'text', text: 'ok' }],
          usage: { totalTokens: 0, cost: { total: 0 } },
        }),
      };
    },
  };
  const context = fake<RequestContext>({
    modelRegistry,
    sessionManager: { getBranch: () => [] },
  });
  const model = fake<RequestModel>({ id: 'm', provider: 'p' });
  return { requests, context, model };
}

test('recent conversation masks a registered value split across text parts', () => {
  const events = createEventBus();
  const { close } = installMask(events);
  events.emit('secretify:register', { values: [sentinel] });
  try {
    const excerpts = recentConversation(
      assistantBranch('x SYNTHETIC_VAL', 'UE y'),
      events,
    );
    const serialized = JSON.stringify(excerpts);
    expect(serialized).not.toContain('VALUE');
    expect(serialized).not.toContain(String.raw`VAL\nUE`);
    expect(excerpts[0]?.text).toMatch(exactMarker);
  } finally {
    close();
  }
});

test('recent conversation does not use registered values without a session mask', () => {
  const events = createEventBus();
  events.emit('secretify:register', { values: [sentinel] });
  const excerpts = recentConversation(
    assistantBranch(`note ${sentinel}`),
    events,
  );
  expect(excerpts[0]?.text).toContain(sentinel);
});

test('recent conversation keeps the default limit of six messages', () => {
  const messages = Array.from({ length: 8 }, (_, index) => ({
    type: 'message',
    message: { role: 'user', content: `m${index}` },
  }));
  const excerpts = recentConversation(
    fake<ExcerptContext>({ sessionManager: { getBranch: () => messages } }),
    createEventBus(),
  );
  expect(excerpts.map(({ text }) => text)).toEqual([
    'm2',
    'm3',
    'm4',
    'm5',
    'm6',
    'm7',
  ]);
});

test('request payload masks the system prompt and the conversation', async () => {
  const events = createEventBus();
  const { close } = installMask(events);
  events.emit('secretify:register', { values: [sentinel] });
  const { requests, context, model } = recordingModel();
  try {
    await requestText({ appendUsage() {}, events }, context, model, {
      extension: 'predict',
      systemPrompt: `use ${sentinel}`,
      content: [{ role: 'user', text: `hi ${sentinel}` }],
      signal: new AbortController().signal,
      maxTokens: 8,
    });
  } finally {
    close();
  }
  expect(requests).toHaveLength(1);
  expect(requests[0]?.systemPrompt).not.toContain(sentinel);
  expect(requests[0]?.content).not.toContain(sentinel);
  expect(requests[0]?.content).toMatch(exactMarker);
});

test('request payload is sent when a short registered value occurs in field names', async () => {
  const events = createEventBus();
  const { close } = installMask(events);
  events.emit('secretify:register', { values: ['ext'] });
  const { requests, context, model } = recordingModel();
  try {
    const output = await requestText(
      { appendUsage() {}, events },
      context,
      model,
      {
        extension: 'predict',
        systemPrompt: 'Predict.',
        content: [{ role: 'user', text: 'hello' }],
        signal: new AbortController().signal,
        maxTokens: 8,
      },
    );
    expect(output).toBe('ok');
  } finally {
    close();
  }
  expect(requests).toHaveLength(1);
});
