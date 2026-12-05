import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { initialState, reduce, totalUsage } from '../src/events.ts';
import type { EventState } from '../src/events.ts';
import { fixture } from './helpers.ts';

function replay(name: string): EventState {
  return readFileSync(fixture(name), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as unknown)
    .reduce<EventState>((state, event) => reduce(state, event), initialState());
}

describe('events', () => {
  it('#8 tool calls in arrival order with parsed and serialized args', () => {
    const state = replay('basic');

    expect(state.toolCalls.map((c) => c.function.name)).toStrictEqual(['read', 'edit']);

    const [read, edit] = state.toolCalls;

    expect(read?.id).toBe('c1');
    expect(read?.parsedArguments).toStrictEqual({ path: '/skills/ts-node/SKILL.md' });
    expect(JSON.parse(String(edit?.function.arguments))).toStrictEqual(edit?.parsedArguments);
  });

  it('#9 final text: text parts of the last assistant message only', () => {
    const state = replay('basic');

    expect(state.lastAssistantText).toBe('Done. Bye.');
    expect(state.error).toBeUndefined();
    expect([state.settled]).toStrictEqual([true]);
  });

  it('usage sums finished assistant messages across turns', () => {
    const usage = totalUsage(replay('basic'));

    expect({ input: usage.input, output: usage.output, cacheRead: usage.cacheRead }).toStrictEqual({
      input: 130,
      output: 12,
      cacheRead: 10,
    });
    expect(Math.abs(usage.cost - 0.003)).toBeLessThan(1e-12);
  });

  it('#10 usage fields from message_end override streaming usage', () => {
    const usage = totalUsage(replay('usage'));

    expect(usage).toStrictEqual({ input: 100, output: 7, cacheRead: 20, cacheWrite: 5, cost: 0.01 });
  });

  it('#13 stream error is recorded; usage of the failed call is kept', () => {
    const state = replay('error');

    expect(state.error).toMatch(/overloaded_error/u);

    const usage = totalUsage(state);

    expect(usage.input).toBe(40);
    expect(usage.output).toBe(6);
    expect(state.toolCalls).toHaveLength(1);
  });

  it('an error followed by a successful auto-retry is not an error', () => {
    const state = replay('retry');

    expect(state.error).toBeUndefined();
    expect(state.lastAssistantText).toBe('recovered');
  });

  it('exhausted retries are an error', () => {
    let state = reduce(initialState(), { type: 'session' });
    state = reduce(state, { type: 'auto_retry_end', success: false, finalError: 'rate limited' });

    expect(state.error).toMatch(/retries exhausted: rate limited/u);
  });

  it('missing session header is an error', () => {
    expect(replay('noheader').error).toBe('PiProvider: no session header');
  });

  it('agent_settled aborted is an error', () => {
    expect(replay('aborted').error).toBe('PiProvider: pi run aborted');
  });

  it('u+2028 survives into the final text', () => {
    expect(replay('unicode').lastAssistantText).toBe('line\u2028sep\u2029para');
  });

  it('unknown shapes degrade instead of throwing', () => {
    let state = reduce(initialState(), { type: 'session' });
    state = reduce(state, { type: 'message_end', message: { role: 'assistant', content: 42 } });
    state = reduce(state, { type: 'tool_execution_start' });
    state = reduce(state, 'not an object');

    expect(state.lastAssistantText).toBe('');
    expect(state.toolCalls[0]?.function.name).toBe('unknown');
    expect(state.error).toMatch(/not a JSON object/u);
  });
});
