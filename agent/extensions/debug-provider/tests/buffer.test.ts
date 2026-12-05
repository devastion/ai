import { describe, expect, it } from 'vitest';

import { createBuffer, isContentEvent, pushEvent } from '../src/buffer.ts';

const LIMITS = { maxEvents: 3, maxBytes: 1000 };

describe('pushEvent', () => {
  it('stores each event once as its JSONL line with ms since the start', () => {
    const buffer = createBuffer(1000, LIMITS);
    pushEvent(buffer, { type: 'ping' }, 1250);

    expect(buffer.lines).toStrictEqual(['{"ms":250,"data":{"type":"ping"}}']);
    expect(buffer.count).toBe(1);
  });

  it('stops buffering at the event cap but keeps the exact count', () => {
    const buffer = createBuffer(0, LIMITS);
    for (let i = 0; i < 10; i += 1) {
      pushEvent(buffer, { i }, i);
    }

    expect(buffer.lines).toHaveLength(3);
    expect(buffer.count).toBe(10);
    expect([buffer.truncated]).toStrictEqual([true]);
  });

  it('stops buffering at the byte cap, counting UTF-8 bytes', () => {
    const buffer = createBuffer(0, { maxEvents: 100, maxBytes: 60 });
    pushEvent(buffer, { t: 'ééééééé' }, 0);
    pushEvent(buffer, { t: 'ééééééé' }, 0);

    expect(buffer.lines).toHaveLength(1);
    expect([buffer.truncated]).toStrictEqual([true]);
    expect(buffer.count).toBe(2);
  });

  it('measures TTFT at the first content delta, not at the first event', () => {
    const buffer = createBuffer(0, LIMITS);
    pushEvent(buffer, { type: 'message_start' }, 10);
    pushEvent(buffer, { type: 'content_block_delta', delta: { text: 'a' } }, 40);

    expect(buffer.firstEventMs).toBe(10);
    expect(buffer.firstContentMs).toBe(40);
  });

  it('keeps timing after truncation', () => {
    const buffer = createBuffer(0, { maxEvents: 1, maxBytes: 1000 });
    pushEvent(buffer, { type: 'message_start' }, 1);
    pushEvent(buffer, { type: 'content_block_delta' }, 9);

    expect(buffer.firstContentMs).toBe(9);
  });

  it('stores a placeholder for an event that cannot be serialised', () => {
    const buffer = createBuffer(0, LIMITS);
    pushEvent(buffer, { n: 1n }, 0);

    expect(buffer.lines).toStrictEqual(['{"ms":0,"data":"[unserializable event]"}']);
  });
});

describe('isContentEvent', () => {
  it.each([
    [{ type: 'content_block_delta' }, true],
    [{ type: 'response.output_text.delta' }, true],
    [{ type: 'message_delta' }, false],
    [{ type: 'message_start' }, false],
    [{ choices: [{ delta: { content: 'hi' } }] }, true],
    [{ choices: [{ delta: { role: 'assistant' } }] }, false],
    [{ candidates: [{ content: { parts: [{ text: 'x' }] } }] }, true],
    ['text', false],
  ])('classifies %j', (data, expected) => {
    expect(isContentEvent(data)).toStrictEqual(expected);
  });
});
