import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { BLOCK_REASON } from '../src/index.ts';
import { createHarness } from './fake-pi.ts';
import type { Harness, HarnessOptions } from './fake-pi.ts';

const OLD = 'old-session-secret-9999';

function configFile(config: unknown): string {
  const dir = mkdtempSync(join(tmpdir(), 'redact-'));
  const path = join(dir, 'redact.json');
  writeFileSync(path, JSON.stringify(config));
  return path;
}

async function started(options: HarnessOptions = {}): Promise<Harness> {
  const h = createHarness(options);
  await h.start();
  return h;
}

function text(reply: unknown): string {
  const { content } = reply as { content: Array<{ text: string }> };
  return content[0]?.text ?? '';
}

describe('config and ui options', () => {
  it('honours minValueLength', async () => {
    const env = { MY_TOKEN: 'abcde' };
    const strict = await started({ env });

    await expect(strict.result('abcde')).resolves.toBeUndefined();

    const loose = await started({ env, configPath: configFile({ minValueLength: 4 }) });

    expect(text(await loose.result('abcde'))).toBe('[REDACTED:env:MY_TOKEN]');
  });

  it('skips .env files with scanDotenv false', async () => {
    const files = { '/repo/.env': 'DB=dbvalue-12345' };
    const h = await started({ files, configPath: configFile({ scanDotenv: false }) });

    await expect(h.result('dbvalue-12345')).resolves.toBeUndefined();
  });

  it('warns and uses defaults for a malformed redact.json', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'redact-'));
    const path = join(dir, 'redact.json');
    writeFileSync(path, '{ nope');
    const h = await started({ env: { MY_TOKEN: OLD }, configPath: path });

    expect(h.notifications.map((n) => n.message).join(' ')).toContain('using defaults');
    expect(text(await h.result(OLD))).toBe('[REDACTED:env:MY_TOKEN]');
  });

  it('blocks placeholder writes and runs /redact without a UI', async () => {
    const h = await started({ env: { MY_TOKEN: OLD }, hasUI: false });

    await expect(h.call('write', { path: 'a', content: '[REDACTED:jwt]' })).resolves.toStrictEqual({
      block: true,
      reason: BLOCK_REASON,
    });
    expect(text(await h.result(OLD))).toBe('[REDACTED:env:MY_TOKEN]');

    await h.command('');

    expect(h.notifications.at(-1)?.message).toContain('env:MY_TOKEN 1');
  });

  it('does not block placeholder writes when disabled', async () => {
    const h = await started({ configPath: configFile({ enabled: false }) });

    await expect(h.call('write', { path: 'a', content: '[REDACTED:jwt]' })).resolves.toBeUndefined();
  });

  it('counts a secret once when structuredContent mirrors content', async () => {
    const h = await started({ env: { MY_TOKEN: OLD } });
    await h.result(OLD, { structuredContent: { out: OLD } });
    await h.command('');

    expect(h.notifications.at(-1)?.message).toContain('env:MY_TOKEN 1');
  });
});
