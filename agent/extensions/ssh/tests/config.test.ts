import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { defaultConfig, filterSshArgs, loadConfig, parseConfig } from '../src/config.ts';

describe('parseConfig', () => {
  it('accepts valid values', () => {
    const { config, warnings } = parseConfig(
      { connectTimeoutSec: 5, controlPersistSec: 0, operationTimeoutSec: 9, extraSshArgs: ['-J', 'bastion'] },
      'ssh.json',
    );

    expect(config).toStrictEqual({
      connectTimeoutSec: 5,
      controlPersistSec: 0,
      operationTimeoutSec: 9,
      extraSshArgs: ['-J', 'bastion'],
    });
    expect(warnings).toStrictEqual([]);
  });

  it('falls back to defaults with a warning per invalid value', () => {
    const { config, warnings } = parseConfig({ connectTimeoutSec: 0, operationTimeoutSec: 'x' }, 'ssh.json');

    expect(config).toStrictEqual(defaultConfig());
    expect(warnings).toHaveLength(2);
  });

  it('rejects a config that is not an object', () => {
    expect(parseConfig([], 'ssh.json').warnings).toHaveLength(1);
  });

  it('rejects extraSshArgs that is not a string array', () => {
    const { config, warnings } = parseConfig({ extraSshArgs: [1] }, 'ssh.json');

    expect(config.extraSshArgs).toStrictEqual([]);
    expect(warnings).toHaveLength(1);
  });
});

describe('filterSshArgs', () => {
  it('drops host-key weakening entries together with their -o', () => {
    expect(filterSshArgs(['-o', 'StrictHostKeyChecking=no', '-J', 'b'])).toStrictEqual({
      args: ['-J', 'b'],
      rejected: ['StrictHostKeyChecking=no'],
    });
    expect(filterSshArgs(['-oUserKnownHostsFile=/dev/null']).rejected).toHaveLength(1);
    expect(filterSshArgs(['-o', 'StrictHostKeyChecking=accept-new']).rejected).toStrictEqual([]);
  });
});

describe('loadConfig', () => {
  it('uses defaults silently when the file is missing', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ssh-config-'));
    try {
      await expect(loadConfig(join(dir, 'ssh.json'))).resolves.toStrictEqual({ config: defaultConfig(), warnings: [] });
    } finally {
      await rm(dir, { recursive: true });
    }
  });

  it('warns about invalid JSON and never throws', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ssh-config-'));
    try {
      await writeFile(join(dir, 'ssh.json'), '{ nope');
      const { config, warnings } = await loadConfig(join(dir, 'ssh.json'));

      expect(config).toStrictEqual(defaultConfig());
      expect(warnings[0]).toMatch(/not valid JSON/u);
    } finally {
      await rm(dir, { recursive: true });
    }
  });
});
