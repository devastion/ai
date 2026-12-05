import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { DEFAULT_TIMEOUT_MS, loadConfig } from '../src/config.ts';
import type { LoadResult } from '../src/config.ts';

describe('loadConfig', () => {
  let dir = '';

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ask-user-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  async function load(content: string): Promise<LoadResult> {
    const path = join(dir, 'ask-user.json');
    await writeFile(path, content);
    return loadConfig(path);
  }

  it('treats a missing file as the defaults', async () => {
    const result = await loadConfig(join(dir, 'missing.json'));

    expect(result).toStrictEqual({ config: { timeoutMs: DEFAULT_TIMEOUT_MS }, warnings: [] });
  });

  it('reads timeoutMs, including 0', async () => {
    const some = await load('{"timeoutMs": 1000}');
    const zero = await load('{"timeoutMs": 0}');

    expect(some.config.timeoutMs).toBe(1000);
    expect(zero.config.timeoutMs).toBe(0);
  });

  it.each(['-1', '1.5', '"x"', 'null'])('warns and defaults on timeoutMs %s, naming the key', async (bad) => {
    const result = await load(`{"timeoutMs": ${bad}}`);

    expect(result.config.timeoutMs).toBe(DEFAULT_TIMEOUT_MS);
    expect(result.warnings.join(',')).toContain('timeoutMs');
  });

  it('warns on broken JSON and unknown keys without throwing', async () => {
    const broken = await load('{');
    const array = await load('[]');
    const unknown = await load('{"other": 1}');

    expect(broken.warnings).toHaveLength(1);
    expect(array.warnings).toHaveLength(1);
    expect(unknown.warnings.join(',')).toContain('other');
  });

  it('warns when the path cannot be read as a file', async () => {
    const result = await loadConfig(dir);

    expect(result.config.timeoutMs).toBe(DEFAULT_TIMEOUT_MS);
    expect(result.warnings).toHaveLength(1);
  });
});
