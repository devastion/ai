import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { CONFIG_DIR_NAME } from '@earendil-works/pi-coding-agent';
import { afterEach, describe, expect, it } from 'vitest';

import { failing, PACKAGE_JSON, scripted, started } from './fake-pi.ts';

describe('verify-gate configuration', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  function project(config: unknown): string {
    const prefix = join(tmpdir(), 'vg-proj-');
    const dir = realpathSync(mkdtempSync(prefix));
    dirs.push(dir);
    mkdirSync(join(dir, CONFIG_DIR_NAME));
    writeFileSync(join(dir, CONFIG_DIR_NAME, 'verify-gate.json'), JSON.stringify(config));
    return dir;
  }

  it('does not continue with maxRounds 0', async () => {
    const cwd = project({ maxRounds: 0 });
    const h = await started({ cwd, respond: scripted({ typecheck: failing('bad') }) });
    await h.prompt();
    await h.edit();

    await expect(h.settle()).resolves.toBeUndefined();
    expect(h.status()).toBe('✗ checks');
    expect(h.notifications.at(-1)?.message).toContain('after 0 rounds');
  });

  const COMMANDS = { commands: [{ name: 'mine', cmd: ['mycheck', '--x'], timeoutSec: 7 }] };

  it('uses the commands of a trusted project config instead of autodetection', async () => {
    const cwd = project(COMMANDS);
    const h = await started({ cwd, files: { [`${cwd}/package.json`]: PACKAGE_JSON }, bins: ['/usr/bin/mycheck'] });
    await h.prompt();
    await h.edit();
    await h.settle();

    expect(h.calls.map((c) => [c.command, c.args, c.options?.timeout])).toStrictEqual([
      ['/usr/bin/mycheck', ['--x'], 7000],
    ]);
  });

  it('ignores the project config of an untrusted project', async () => {
    const cwd = project(COMMANDS);
    const h = await started({
      cwd,
      trusted: false,
      files: { [`${cwd}/package.json`]: PACKAGE_JSON },
      bins: ['/usr/bin/mycheck', '/usr/bin/npm'],
    });
    await h.prompt();
    await h.edit();
    await h.settle();

    expect(h.calls).toStrictEqual([]);
    expect(h.notifications.map((n) => n.message)).toStrictEqual([
      'verify-gate: no checks found; configure commands in verify-gate.json',
    ]);
  });

  it('warns about an invalid value, naming the key, and keeps the default', async () => {
    const cwd = project({ maxRounds: 9, outputLines: 'many', enabled: false });
    const h = await started({ cwd });
    const messages = h.notifications.map((n) => n.message);

    expect(messages).toHaveLength(2);
    expect(messages[0]).toContain('invalid maxRounds');
    expect(messages[1]).toContain('invalid outputLines');
    expect(h.status()).toBe('checks off');
  });

  it('does not crash on a config that is not an object', async () => {
    const cwd = project([1]);
    const h = await started({ cwd });

    expect(h.notifications[0]?.message).toContain('must contain a JSON object');
  });
});
