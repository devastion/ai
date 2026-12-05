import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { DEFAULT_CONFIG, loadConfig, parseConfig } from '../src/config.ts';

function tempFile(content: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'redact-cfg-'));
  const path = join(dir, 'redact.json');
  writeFileSync(path, content);
  return path;
}

describe('parseConfig', () => {
  it('reads the options', () => {
    const { config, warnings } = parseConfig({
      enabled: false,
      minValueLength: 4,
      scanDotenv: false,
      allow: ['public-key-1', 3],
      envNames: { add: ['SALT'] },
    });

    expect(config).toMatchObject({
      enabled: false,
      minValueLength: 4,
      scanDotenv: false,
      allow: ['public-key-1'],
      envNames: ['SALT'],
    });
    expect(warnings).toStrictEqual([]);
  });

  it('falls back to the default length for a bad minValueLength', () => {
    expect(parseConfig({ minValueLength: 0 }).config.minValueLength).toBe(8);
    expect(parseConfig({ minValueLength: 'x' }).config.minValueLength).toBe(8);
  });

  it('drops invalid and empty-matching patterns in one warning', () => {
    const { config, warnings } = parseConfig({
      patterns: { add: ['(', 'a*', '^', { id: 'corp', regex: 'corp-[0-9]+' }, 'x{2}'] },
    });

    expect(config.patterns.map((p) => p.id)).toStrictEqual(['corp', 'custom-5']);
    expect(warnings).toStrictEqual(['redact: dropped 3 invalid pattern(s)']);
  });

  it('uses defaults for a non-object', () => {
    expect(parseConfig([]).config).toStrictEqual(DEFAULT_CONFIG);
  });
});

describe('loadConfig', () => {
  it('returns defaults without a warning when the file is missing', async () => {
    await expect(loadConfig('/nonexistent/redact.json')).resolves.toStrictEqual({
      config: DEFAULT_CONFIG,
      warnings: [],
    });
  });

  it('returns defaults and a warning for malformed JSON', async () => {
    const loaded = await loadConfig(tempFile('{ not json'));

    expect(loaded.config).toStrictEqual(DEFAULT_CONFIG);
    expect(loaded.warnings).toHaveLength(1);
    expect(loaded.warnings[0]).toContain('using defaults');
  });
});
