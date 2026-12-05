import { METRICS_EVENT } from '@devastion/pi-lib';
import { describe, expect, it } from 'vitest';

import { createHarness } from './fake-pi.ts';

const OLD = 'old-session-secret-9999';

describe('redact metrics event', () => {
  it('emits the kind and running count', async () => {
    const h = createHarness({ env: { MY_TOKEN: OLD } });
    await h.start();
    const seen: unknown[] = [];
    h.core.api.events.on(METRICS_EVENT, (data) => {
      seen.push(data);
    });
    await h.result(`${OLD} ${OLD}`);
    await h.core.emit('agent_settled', { type: 'agent_settled', aborted: false }, h.ctx);

    expect(seen).toStrictEqual([{ ext: 'redact', name: 'count', data: { kind: 'env:MY_TOKEN', n: 2 } }]);
  });
});
