import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { defaultConfig, loadConfig, validateConfig } from '../src/config.ts';

describe('validateConfig', () => {
  it('returns the defaults for an empty object', () => {
    expect(validateConfig({}, 'f')).toStrictEqual({ config: defaultConfig(), warnings: [] });
  });

  it('merges valid values over the defaults', () => {
    const { config, warnings } = validateConfig(
      {
        events: { aborted: true },
        minDurationSec: 30,
        terminal: 'osc777',
        desktop: 'off',
        ntfy: { url: 'https://ntfy.sh/t', includeSummary: true },
      },
      'f',
    );

    expect(warnings).toStrictEqual([]);
    expect(config.events).toStrictEqual({ ...defaultConfig().events, aborted: true });
    expect(config).toMatchObject({
      minDurationSec: 30,
      terminal: 'osc777',
      desktop: 'off',
      ntfy: { url: 'https://ntfy.sh/t', includeSummary: true },
    });
  });

  it('falls back with one warning per invalid key', () => {
    const { config, warnings } = validateConfig(
      { minDurationSec: -1, terminal: 'sparkle', events: { done: 'yes' }, desktop: 3 },
      'f',
    );

    expect(config).toStrictEqual(defaultConfig());
    expect(warnings).toHaveLength(4);
    expect(warnings.map((warning) => /^notify: "(?<key>[^"]+)"/u.exec(warning)?.groups?.['key'])).toStrictEqual([
      'events.done',
      'minDurationSec',
      'terminal',
      'desktop',
    ]);
  });

  it('turns push off for a URL that is not allowed', () => {
    const { config, warnings } = validateConfig({ ntfy: { url: 'http://example.com/x' } }, 'f');

    expect(config.ntfy.url).toBe('');
    expect(warnings).toHaveLength(1);
  });

  it('warns about unknown keys and sections of the wrong type', () => {
    const { warnings } = validateConfig({ nope: 1, events: [], ntfy: 'x' }, 'f');

    expect(warnings).toHaveLength(3);
  });

  it('never reads a token from the file', () => {
    const { config } = validateConfig({ ntfy: { url: 'https://ntfy.sh/t', token: 'secret' } }, 'f');

    expect(JSON.stringify(config)).not.toContain('secret');
  });

  it('uses the defaults when the file is not an object', () => {
    const { config, warnings } = validateConfig([], 'f');

    expect(config).toStrictEqual(defaultConfig());
    expect(warnings).toHaveLength(1);
  });
});

describe('loadConfig', () => {
  it('treats a missing file as normal', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'notify-'));

    await expect(loadConfig(join(dir, 'notify.json'))).resolves.toStrictEqual({
      config: defaultConfig(),
      warnings: [],
    });
  });

  it('warns about invalid JSON and keeps the defaults', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'notify-'));
    const file = join(dir, 'notify.json');
    await writeFile(file, '{ nope');
    const result = await loadConfig(file);

    expect(result.config).toStrictEqual(defaultConfig());
    expect(result.warnings).toHaveLength(1);
  });

  it('reads a valid file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'notify-'));
    const file = join(dir, 'notify.json');
    await writeFile(file, JSON.stringify({ rateLimitSec: 2 }));
    const result = await loadConfig(file);

    expect(result.config.rateLimitSec).toBe(2);
  });
});
