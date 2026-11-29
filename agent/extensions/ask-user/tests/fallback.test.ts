/* oxlint-disable require-await, typescript/require-await, typescript/prefer-readonly-parameter-types, unicorn/no-useless-promise-resolve-reject -- UI fake with canned answers */
import { setTimeout as sleep } from 'node:timers/promises';

import { describe, expect, it } from 'vitest';

import { askFallback, DONE_LABEL, OTHER_LABEL } from '../src/fallback.ts';
import type { FallbackUi } from '../src/fallback.ts';
import type { Question } from '../src/types.ts';

const single: Question = {
  header: 'Auth',
  question: 'Which auth?',
  options: [{ label: 'JWT', description: 'Stateless' }, { label: 'Session' }],
};
const multi: Question = { ...single, header: 'Many', multiSelect: true };

function ui(selects: Array<string | undefined>, inputs: Array<string | undefined> = []): FallbackUi {
  return {
    select: async () => Promise.resolve(selects.shift()),
    input: async () => Promise.resolve(inputs.shift()),
  };
}

function nothing(): string | undefined {
  const none: string[] = [];
  return none.at(0);
}

const options = { signal: undefined, timeoutMs: 0, context: undefined };

describe('askFallback', () => {
  it('cancels when select is dismissed', async () => {
    await expect(askFallback(ui([undefined]), [single], options)).resolves.toStrictEqual({ status: 'cancelled' });
  });

  it('maps a displayed choice back to its label', async () => {
    const result = await askFallback(ui(['JWT — Stateless']), [single], options);
    expect(result).toStrictEqual({
      status: 'answered',
      answers: [{ header: 'Auth', selected: ['JWT'], source: 'user' }],
    });
  });

  it('asks for free text on Other…', async () => {
    const result = await askFallback(ui([OTHER_LABEL], ['custom']), [single], options);
    expect(result).toStrictEqual({
      status: 'answered',
      answers: [{ header: 'Auth', selected: [], other: 'custom', source: 'user' }],
    });
  });

  it('toggles multi-select entries until Done', async () => {
    const result = await askFallback(
      ui([DONE_LABEL, '[ ] Session', '[ ] JWT — Stateless', '[x] Session', DONE_LABEL]),
      [multi],
      options,
    );
    expect(result).toStrictEqual({
      status: 'answered',
      answers: [{ header: 'Many', selected: ['JWT'], source: 'user' }],
    });
  });

  it('reports a timeout when the deadline passed', async () => {
    const slow: FallbackUi = {
      select: async () => {
        await sleep(20);
        return nothing();
      },
      input: async () => Promise.resolve(nothing()),
    };
    const result = await askFallback(slow, [single], { ...options, timeoutMs: 5 });
    expect(result).toStrictEqual({ status: 'timeout' });
  });
});
