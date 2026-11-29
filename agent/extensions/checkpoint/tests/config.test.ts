/* oxlint-disable vitest/prefer-to-be-truthy, vitest/prefer-to-be -- boolean results are asserted with toStrictEqual on the value */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { defaultConfig, loadConfig, parseConfig } from '../src/config.ts';

describe('parseConfig', () => {
  it('returns the defaults for an empty object', () => {
    expect(parseConfig({}, 'c.json')).toStrictEqual({ config: defaultConfig(), warnings: [] });
  });

  it('has the documented defaults', () => {
    expect(defaultConfig()).toStrictEqual({
      enabled: true,
      maxFileSizeMB: 5,
      maxFiles: 20_000,
      gitTimeoutMs: 10_000,
      keepPerSession: 100,
      maxAgeDays: 14,
      extraExcludes: [],
      fileChangingTools: ['write', 'edit', 'bash'],
    });
  });

  it('reads valid values', () => {
    const { config, warnings } = parseConfig(
      { enabled: false, maxFileSizeMB: 2, extraExcludes: ['*.log'], fileChangingTools: ['edit'] },
      'c.json',
    );
    expect(config).toMatchObject({
      enabled: false,
      maxFileSizeMB: 2,
      extraExcludes: ['*.log'],
      fileChangingTools: ['edit'],
    });
    expect(warnings).toStrictEqual([]);
  });

  it('falls back per key with one warning each', () => {
    const { config, warnings } = parseConfig(
      { maxFiles: 'many', keepPerSession: 0, enabled: 'yes', extraExcludes: [1], maxAgeDays: 3 },
      'c.json',
    );
    expect(config.maxFiles).toBe(20_000);
    expect(config.keepPerSession).toBe(100);
    expect(config.enabled).toStrictEqual(true);
    expect(config.extraExcludes).toStrictEqual([]);
    expect(config.maxAgeDays).toBe(3);
    expect(warnings).toHaveLength(4);
  });

  it('warns when the file is not an object', () => {
    expect(parseConfig([], 'c.json').warnings).toHaveLength(1);
  });
});

describe('loadConfig', () => {
  it('gives the defaults without a warning when the file is missing', async () => {
    const result = await loadConfig(join(tmpdir(), 'checkpoint-missing', 'c.json'));
    expect(result).toStrictEqual({ config: defaultConfig(), warnings: [] });
  });

  it('warns about invalid JSON and keeps going', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'checkpoint-cfg-'));
    try {
      const path = join(dir, 'c.json');
      await writeFile(path, '{nope');
      const result = await loadConfig(path);
      expect(result.config).toStrictEqual(defaultConfig());
      expect(result.warnings).toHaveLength(1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
