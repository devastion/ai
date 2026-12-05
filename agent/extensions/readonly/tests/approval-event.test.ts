import { setImmediate } from 'node:timers/promises';

import { deferred } from '@devastion/pi-lib/testing';
import { describe, expect, it } from 'vitest';

import { PLAN, createHarness } from './fake-pi.ts';

describe('plan approval event', () => {
  it.each([true, false])('waits for the raw approval listener and reports its result (%s)', async (seeded) => {
    const h = await createHarness({ selectAnswers: ['Execute'] });
    await h.start();
    await h.command('on');
    const seed = deferred<boolean>();
    const emitted: Array<{ payload: unknown; activeTools: string[] }> = [];
    h.core.events.on('plan-mode/approved/v1', (payload) => {
      emitted.push({ payload, activeTools: [...h.core.activeTools] });
      if (typeof payload === 'object' && payload !== null && 'pending' in payload && Array.isArray(payload.pending)) {
        payload.pending.push(seed.promise);
      }
    });
    const submit = h.submit();
    const beforeSeed = await Promise.race([submit, setImmediate('waiting')]);
    seed.resolve(seeded);
    const result = await submit;

    expect(emitted).toStrictEqual([
      { payload: { ...PLAN, pending: [seed.promise] }, activeTools: ['read', 'bash', 'edit', 'write', 'grep'] },
    ]);
    expect(beforeSeed).toBe('waiting');
    expect(result.content[0]?.text.includes('The plan steps are in the todo list.')).toStrictEqual(seeded);
  });
});
