import type { SessionEntry } from '@earendil-works/pi-coding-agent';
import { describe, expect, it } from 'vitest';

import { focusLabel, parseFocus } from '../src/focus.ts';
import { lastAssistant } from '../src/run.ts';
import { assistantEntry } from './fake-pi.ts';

// SAFETY: the fake entries carry only the fields `lastAssistant` reads.
function branch(...entries: readonly unknown[]): SessionEntry[] {
  return entries as SessionEntry[];
}

describe('lastAssistant', () => {
  it('reads the text blocks and stop reason of the last assistant message', () => {
    const entries = branch(assistantEntry('first'), assistantEntry('second', 'error'));

    expect(lastAssistant(entries)).toStrictEqual({ text: 'second', stopReason: 'error' });
  });

  it('skips non-text blocks and other entries', () => {
    const mixed = {
      type: 'message',
      message: {
        role: 'assistant',
        stopReason: 'stop',
        content: [
          { type: 'thinking', thinking: 'x' },
          { type: 'text', text: 'hi' },
        ],
      },
    };

    expect(
      lastAssistant(branch(mixed, { type: 'message', message: { role: 'user' } }, { type: 'label' })),
    ).toStrictEqual({ text: 'hi', stopReason: 'stop' });
  });

  it('is undefined without an assistant message', () => {
    expect(lastAssistant([])).toBeUndefined();
  });
});

describe('focus reports', () => {
  it('parses focus in and out and ignores other input', () => {
    const inputs = ['\u001B[I', '\u001B[O', 'a', '\u001B[A'];

    expect(inputs.map((data) => parseFocus(data))).toStrictEqual([true, false, undefined, undefined]);
  });

  it('labels the three states', () => {
    expect([true, false, undefined].map((focused) => focusLabel(focused))).toStrictEqual([
      'focused',
      'unfocused',
      'unknown',
    ]);
  });
});
