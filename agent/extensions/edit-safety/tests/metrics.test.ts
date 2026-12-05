import { mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { METRICS_EVENT } from '@devastion/pi-lib';
import { describe, expect, it } from 'vitest';

import { createHarness } from './fake-pi.ts';

let dir = '';

function put(name: string, content: string, mtimeSec: number): string {
  const path = join(dir, name);
  writeFileSync(path, content);
  utimesSync(path, mtimeSec, mtimeSec);
  return path;
}

async function started(config?: string): Promise<ReturnType<typeof createHarness>> {
  const h = createHarness(dir, config);
  await h.start();
  return h;
}

describe('edit-safety metrics event', () => {
  it('emits a reason code, never the message or path', async () => {
    const made = mkdtempSync(join(tmpdir(), 'edit-safety-metric-'));
    try {
      dir = realpathSync(made);
      const h = await started();
      const seen: unknown[] = [];
      h.core.api.events.on(METRICS_EVENT, (data) => {
        seen.push(data);
      });
      const path = put('a.ts', 'one', 1000);
      await h.read(path);
      put('a.ts', 'edited by you', 2000);
      await h.edit(path);

      expect(seen).toStrictEqual([{ ext: 'edit-safety', name: 'block', data: { reason: 'outside-change' } }]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
