import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { defaultConfig, loadConfig } from '../src/config.ts';
import type { LoadResult } from '../src/config.ts';

describe('loadConfig', () => {
  let dir = '';

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'handoff-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  async function load(content: string): Promise<LoadResult> {
    const path = join(dir, 'handoff.json');
    await writeFile(path, content);
    return loadConfig(path);
  }

  it('uses the defaults for a missing file', async () => {
    const result = await loadConfig(join(dir, 'missing.json'));

    expect(result).toStrictEqual({ config: defaultConfig(), warnings: [] });
    expect(defaultConfig()).toStrictEqual({
      review: true,
      autoSend: false,
      maxInputTokens: 100_000,
      timeoutMs: 120_000,
    });
  });

  it('reads valid values', async () => {
    const result = await load('{"review": false, "autoSend": true, "maxInputTokens": 5, "timeoutMs": 10}');

    expect(result).toStrictEqual({
      config: { review: false, autoSend: true, maxInputTokens: 5, timeoutMs: 10 },
      warnings: [],
    });
  });

  it.each([
    ['review', '"yes"'],
    ['autoSend', '1'],
    ['maxInputTokens', '0'],
    ['timeoutMs', '1.5'],
  ])('falls back on invalid %s', async (key, bad) => {
    const result = await load(`{"${key}": ${bad}}`);

    expect(result.config).toStrictEqual(defaultConfig());
    expect(result.warnings.join(',')).toContain(key);
  });

  it('warns on broken JSON, non-objects, unknown keys and unreadable paths', async () => {
    const broken = await load('{');
    const array = await load('[]');
    const unknown = await load('{"model": "x"}');
    const unreadable = await loadConfig(dir);

    expect(broken.warnings).toHaveLength(1);
    expect(array.warnings).toHaveLength(1);
    expect(unknown.warnings.join(',')).toContain('model');
    expect(unreadable.warnings).toHaveLength(1);
  });
});
