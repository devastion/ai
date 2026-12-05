import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { defaultConfig, loadConfig, parseConfig } from '../src/config.ts';

describe('parseConfig', () => {
  it('accepts valid values', () => {
    const { config, warnings } = parseConfig(
      { defaultMode: 'full', expandedLines: { read: 5, ls: 2 } },
      'tool-renderer.json',
    );

    expect(config.defaultMode).toBe('full');
    expect(config.expandedLines).toStrictEqual({ ...defaultConfig().expandedLines, read: 5, ls: 2 });
    expect(warnings).toStrictEqual([]);
  });

  it('falls back to defaults with a warning per invalid value', () => {
    const { config, warnings } = parseConfig(
      { defaultMode: 'tiny', expandedLines: { read: 0, bash: 'x' } },
      'tool-renderer.json',
    );

    expect(config).toStrictEqual(defaultConfig());
    expect(warnings).toHaveLength(3);
  });

  it('rejects an expandedLines that is not an object', () => {
    const { config, warnings } = parseConfig({ expandedLines: 4 }, 'tool-renderer.json');

    expect(config).toStrictEqual(defaultConfig());
    expect(warnings).toHaveLength(1);
  });

  it('rejects a config that is not an object', () => {
    const { config, warnings } = parseConfig([], 'tool-renderer.json');

    expect(config).toStrictEqual(defaultConfig());
    expect(warnings).toHaveLength(1);
  });
});

describe('loadConfig', () => {
  it('gives defaults for a missing file without a warning', async () => {
    const result = await loadConfig(join(tmpdir(), 'no-such-tool-renderer.json'));

    expect(result.config).toStrictEqual(defaultConfig());
    expect(result.warnings).toStrictEqual([]);
  });

  it('warns about invalid JSON', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tool-renderer-'));
    try {
      const path = join(dir, 'tool-renderer.json');
      await writeFile(path, '{nope');
      const result = await loadConfig(path);

      expect(result.config).toStrictEqual(defaultConfig());
      expect(result.warnings).toHaveLength(1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
