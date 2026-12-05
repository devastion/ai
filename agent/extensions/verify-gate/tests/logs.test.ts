import { stat, readFile, rm } from 'node:fs/promises';
import { dirname } from 'node:path';

import { describe, expect, it } from 'vitest';

import { realDeps } from '../src/deps.ts';

describe('failure logs', () => {
  it('retains unique private files in private directories', async () => {
    const deps = realDeps();
    const first = await deps.writeLog('first');
    const second = await deps.writeLog('second');
    try {
      expect(first).not.toBe(second);

      await expect(readFile(first, 'utf8')).resolves.toBe('first');

      const file = await stat(first);
      const dir = await stat(dirname(first));

      expect(file.mode % 0o1000).toBe(0o600);
      expect(dir.mode % 0o1000).toBe(0o700);
    } finally {
      await rm(dirname(first), { recursive: true, force: true });
      await rm(dirname(second), { recursive: true, force: true });
    }
  });
});
