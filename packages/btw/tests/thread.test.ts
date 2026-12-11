import { describe, expect, it } from 'vite-plus/test';
import type { convertToLlm } from '@earendil-works/pi-coding-agent';
import {
  ENTRY,
  RESET,
  requestMessages,
  threadOf,
  transcript,
} from '../src/thread.ts';
import type { Model } from '../src/thread.ts';

type Message = ReturnType<typeof convertToLlm>[number];
type AssistantContent = Extract<
  Message,
  { role: 'assistant' }
>['content'][number];

const usage = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

const model: Model = {
  api: 'anthropic-messages',
  provider: 'anthropic',
  id: 'm',
};

function user(text: string): Message {
  return { role: 'user', content: text, timestamp: 0 };
}

function assistant(content: Array<AssistantContent>): Message {
  return {
    role: 'assistant',
    content,
    api: 'anthropic-messages',
    provider: 'anthropic',
    model: 'm',
    usage,
    stopReason: 'stop',
    timestamp: 0,
  };
}

function toolResult(toolName: string, text: string): Message {
  return {
    role: 'toolResult',
    toolCallId: 'call-1',
    toolName,
    content: [{ type: 'text', text }],
    isError: false,
    timestamp: 0,
  };
}

const turn = (question: string) => ({
  type: 'custom',
  customType: ENTRY,
  data: { question, answer: `answer to ${question}`, model: 'anthropic/m' },
});

describe('threadOf', () => {
  it('keeps the turns after the last reset', () => {
    const thread = threadOf([
      turn('a'),
      { type: 'custom', customType: RESET },
      turn('b'),
      { type: 'message' },
      turn('c'),
    ]);
    expect(thread.map((item) => item.question)).toEqual(['b', 'c']);
    expect(thread[0]).toEqual({
      question: 'b',
      answer: 'answer to b',
      model: 'anthropic/m',
    });
  });

  it('skips entries whose data is not a turn', () => {
    const thread = threadOf([
      { type: 'custom', customType: ENTRY },
      {
        type: 'custom',
        customType: ENTRY,
        data: { question: 'q', model: 'anthropic/m' },
      },
      turn('kept'),
    ]);
    expect(thread.map((item) => item.question)).toEqual(['kept']);
  });
});

describe('transcript', () => {
  it('renders messages, tool calls and results as text', () => {
    const text = transcript([
      user('read a.ts'),
      assistant([
        { type: 'text', text: 'Let me look' },
        {
          type: 'toolCall',
          id: 'call-1',
          name: 'read',
          arguments: { path: 'a.ts' },
        },
      ]),
      toolResult('read', 'file body'),
      assistant([{ type: 'text', text: 'It has X' }]),
    ]);
    expect(text).toBe(
      'User: read a.ts\n\nAssistant: Let me look\nTool call read: {"path":"a.ts"}\n\nTool result read: file body\n\nAssistant: It has X',
    );
  });

  it('caps a long tool result', () => {
    const text = transcript([toolResult('read', 'x'.repeat(5000))]);
    expect(text).toContain(`${'x'.repeat(2000)}…`);
    expect(text).not.toContain('x'.repeat(2001));
  });

  it('drops the oldest messages past the budget', () => {
    const text = transcript(
      Array.from({ length: 10 }, (_, index) =>
        user(`${index}:${'x'.repeat(20_000)}`),
      ),
    );
    expect(text.length).toBeLessThanOrEqual(120_000);
    expect(text).toContain('User: 9:');
    expect(text).not.toContain('User: 0:');
  });

  it('truncates a single oversized message instead of dropping it', () => {
    const text = transcript([
      user(`log:${'y'.repeat(150_000)}`),
      user('question?'),
    ]);
    expect(text.length).toBeLessThanOrEqual(120_000);
    expect(text).toContain('User: log:');
    expect(text).toContain('User: question?');
  });
});

describe('requestMessages', () => {
  it('wraps the transcript, then the thread in order, then the question', () => {
    const messages = requestMessages(
      'User: hi',
      [{ question: 'q1', answer: 'a1', model: 'anthropic/m' }],
      'q2',
      model,
    );
    expect(messages.map((message) => message.role)).toEqual([
      'user',
      'user',
      'assistant',
      'user',
    ]);
    expect(messages[0]).toMatchObject({
      content: '<conversation>\nUser: hi\n</conversation>',
    });
    expect(messages[1]).toMatchObject({ content: 'q1' });
    expect(messages[2]).toMatchObject({
      content: [{ type: 'text', text: 'a1' }],
    });
    expect(messages[3]).toMatchObject({ content: 'q2' });
  });
});
