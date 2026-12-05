import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { DEFAULT_CONFIG, loadConfig, parseConfig } from '../src/config.ts';

const dirs: string[] = [];

async function load(content?: string): ReturnType<typeof loadConfig> {
  const dir = await mkdtemp(join(tmpdir(), 'process-config-'));
  dirs.push(dir);
  const path = join(dir, 'process.json');
  if (content !== undefined) {
    await writeFile(path, content);
  }
  return loadConfig(path);
}

describe('process config', () => {
  afterEach(async () => {
    await Promise.all(
      dirs.splice(0).map(async (dir) => {
        await rm(dir, { recursive: true, force: true });
      }),
    );
  });

  it('uses the defaults for a missing file without a warning', async () => {
    await expect(load()).resolves.toStrictEqual({ config: DEFAULT_CONFIG, warnings: [] });
  });

  it('reads valid values', async () => {
    const loaded = await load(
      JSON.stringify({
        maxProcesses: 2,
        bufferLines: 100,
        stopGraceSec: 0,
        defaultReadyTimeoutSec: 30,
        env: { PORT: '3000' },
      }),
    );

    expect(loaded).toStrictEqual({
      config: {
        maxProcesses: 2,
        bufferLines: 100,
        stopGraceSec: 0,
        defaultReadyTimeoutSec: 30,
        env: { PORT: '3000' },
      },
      warnings: [],
    });
  });

  it('reports invalid values and falls back per key', async () => {
    const loaded = await load(
      JSON.stringify({
        maxProcesses: 0,
        bufferLines: 'x',
        defaultReadyTimeoutSec: 601,
        env: { A: 1, B: 'ok' },
        extra: true,
      }),
    );

    expect(loaded.config).toStrictEqual({ ...DEFAULT_CONFIG, env: { B: 'ok' } });
    expect(loaded.warnings).toHaveLength(5);
    expect(loaded.warnings.join('\n')).toContain('"maxProcesses" must be an integer >= 1');
    expect(loaded.warnings.join('\n')).toContain('unknown key "extra"');
  });

  it('reports a file that is not JSON or not an object', async () => {
    const bad = await load('{nope');

    expect(bad.config).toStrictEqual(DEFAULT_CONFIG);
    expect(bad.warnings[0]).toContain('not valid JSON');
    expect(parseConfig([], '/x').warnings[0]).toContain('must hold a JSON object');
  });
});
