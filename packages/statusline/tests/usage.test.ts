import { describe, expect, it } from 'vite-plus/test';
import { SessionManager } from '@earendil-works/pi-coding-agent';
import { usageReader } from '../src/usage.ts';

function assistant(input: number, output: number, cost: number) {
  return {
    role: 'assistant' as const,
    content: [{ type: 'text' as const, text: 'ok' }],
    api: 'anthropic-messages',
    provider: 'anthropic',
    model: 'test',
    stopReason: 'stop' as const,
    timestamp: 0,
    usage: {
      input,
      output,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: input + output,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: cost },
    },
  };
}

describe('usageReader', () => {
  it('sums the active branch and leaves out an abandoned one', () => {
    const session = SessionManager.inMemory();
    const read = usageReader();
    const first = session.appendMessage(assistant(100, 10, 0.5));
    session.appendMessage(assistant(1000, 100, 5));
    expect(read(session)).toEqual({
      input: 1100,
      output: 110,
      cost: 5.5,
      promptCost: 5.5,
    });

    session.branch(first);
    session.appendMessage(assistant(200, 20, 1));
    expect(read(session)).toEqual({
      input: 300,
      output: 30,
      cost: 1.5,
      promptCost: 1.5,
    });
  });
});
