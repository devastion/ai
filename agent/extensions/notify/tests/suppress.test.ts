import { describe, expect, it } from 'vitest';

import { defaultConfig } from '../src/config.ts';
import { shouldNotify } from '../src/suppress.ts';
import type { SuppressState } from '../src/suppress.ts';
import type { Kind, NotifyConfig } from '../src/types.ts';

const NOW = 1_000_000;

function state(overrides: Partial<SuppressState>): SuppressState {
  return {
    now: NOW,
    enabled: true,
    mutedUntil: undefined,
    focused: undefined,
    lastSent: {},
    durationSec: 40,
    ...overrides,
  };
}

type Row = {
  readonly name: string;
  readonly kind: Kind;
  readonly state: Partial<SuppressState>;
  readonly config: Partial<NotifyConfig>;
  readonly expected: boolean;
};

function row(name: string, kind: Kind, extra: Pick<Row, 'expected'> & Partial<Row>): Row {
  return { name, kind, state: {}, config: {}, ...extra };
}

const ROWS: readonly Row[] = [
  row('a run shorter than the minimum', 'done', { expected: false, state: { durationSec: 8 } }),
  row('a long run with unknown focus', 'done', { expected: true, state: { focused: undefined } }),
  row('a long run in a focused terminal', 'done', { expected: false, state: { focused: true } }),
  row('a long run in an unfocused terminal', 'done', { expected: true, state: { focused: false } }),
  row('focused, with onlyWhenUnfocused off', 'waiting', {
    expected: true,
    state: { focused: true },
    config: { onlyWhenUnfocused: false },
  }),
  row('a second done 5 s after the first', 'done', { expected: false, state: { lastSent: { done: NOW - 5000 } } }),
  row('a second done 10 s after the first', 'done', { expected: true, state: { lastSent: { done: NOW - 10_000 } } }),
  row('a different kind inside the window', 'error', { expected: true, state: { lastSent: { done: NOW - 1000 } } }),
  row('a muted session', 'done', { expected: false, state: { mutedUntil: NOW + 60_000 } }),
  row('an expired mute', 'done', { expected: true, state: { mutedUntil: NOW - 1 } }),
  row('a session switched off', 'done', { expected: false, state: { enabled: false } }),
  row('a disabled kind', 'aborted', { expected: false }),
  row('a run with no recorded start', 'done', { expected: true, state: { durationSec: undefined } }),
  row('waiting ignores the minimum duration', 'waiting', { expected: true, state: { durationSec: 1 } }),
];

describe('shouldNotify', () => {
  it.each(ROWS)('$name', (entry) => {
    const config = { ...defaultConfig(), ...entry.config };

    expect(shouldNotify(entry.kind, state(entry.state), config)).toBe(entry.expected);
  });
});
