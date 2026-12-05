import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { defaultConfig, loadConfig, validateConfig } from '../src/config.ts';

describe('validateConfig', () => {
  it('merges valid values over the defaults', () => {
    const { config, warnings } = validateConfig({ maxSkills: 5, hideStatuses: [] }, 'cfg');

    expect(config).toStrictEqual({ ...defaultConfig(), maxSkills: 5, hideStatuses: [] });
    expect(warnings).toStrictEqual([]);
  });

  it('falls back per key with one warning naming the key', () => {
    const { config, warnings } = validateConfig({ pathMaxChars: 'wide', gitRefreshMs: -1, maxSkills: 2 }, 'cfg');

    expect(config).toStrictEqual({ ...defaultConfig(), maxSkills: 2 });
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain('"pathMaxChars"');
    expect(warnings[1]).toContain('"gitRefreshMs"');
  });

  it('warns about unknown keys and rejects a non-object', () => {
    expect(validateConfig({ nope: 1 }, 'cfg').warnings[0]).toContain('unknown key "nope"');
    expect(validateConfig([], 'cfg').config).toStrictEqual(defaultConfig());
  });
});

describe('loadConfig', () => {
  it('uses the defaults silently when the file is missing', async () => {
    const result = await loadConfig(join(tmpdir(), 'statusline-missing', 'statusline.json'));

    expect(result).toStrictEqual({ config: defaultConfig(), warnings: [] });
  });

  it('uses the defaults and warns with the path for invalid JSON', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'statusline-'));
    const path = join(dir, 'statusline.json');
    await writeFile(path, '{ nope');
    const result = await loadConfig(path);

    expect(result.config).toStrictEqual(defaultConfig());
    expect(result.warnings[0]).toContain(path);
  });
});
