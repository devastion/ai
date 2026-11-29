import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { BLOCK_REASON } from '../src/index.ts';
import { createHarness } from './fake-pi.ts';
import type { Harness, HarnessOptions } from './fake-pi.ts';

const GH = `ghp_${'a1B2c3D4e5'.repeat(3)}abcdef`;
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

describe('tool_result', () => {
  it('redacts env values (1)', async () => {
    const h = await started({ env: { GITHUB_TOKEN: GH } });
    expect(text(await h.result(`GITHUB_TOKEN=${GH}`))).toBe('GITHUB_TOKEN=[REDACTED:env:GITHUB_TOKEN]');
  });

  it('redacts values from .env (2)', async () => {
    const h = await started({ files: { '/repo/.env': 'DB_PW=pg-pass-value-1' } });
    expect(text(await h.result('failed: pg-pass-value-1'))).toBe('failed: [REDACTED:dotenv:DB_PW]');
  });

  it('does not redact short values (6)', async () => {
    const h = await started({ env: { MY_TOKEN: 'short' } });
    await expect(h.result('MY_TOKEN=short')).resolves.toBeUndefined();
  });

  it('returns undefined without secrets (10)', async () => {
    const h = await started();
    await expect(h.result('nothing here')).resolves.toBeUndefined();
  });

  it('keeps image blocks, details and isError untouched', async () => {
    const h = await started({ env: { MY_TOKEN: 'token-value-1' } });
    const reply = (await h.result('token-value-1', {
      content: [
        { type: 'image', data: 'x', mimeType: 'image/png' },
        { type: 'text', text: 'token-value-1' },
      ],
    })) as Record<string, unknown>;
    expect(Object.keys(reply)).toStrictEqual(['content']);
    expect((reply['content'] as unknown[])[0]).toStrictEqual({ type: 'image', data: 'x', mimeType: 'image/png' });
  });

  it('redacts structuredContent and returns it with content', async () => {
    const h = await started({ env: { MY_TOKEN: 'token-value-1' } });
    const reply = (await h.result('ok', { structuredContent: { a: ['token-value-1'] } })) as Record<string, unknown>;
    expect(reply['structuredContent']).toStrictEqual({ a: ['[REDACTED:env:MY_TOKEN]'] });
  });

  it('honours allow and reports invalid patterns once (7)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'redact-'));
    const configPath = join(dir, 'redact.json');
    writeFileSync(
      configPath,
      JSON.stringify({ allow: ['public-test-key-1'], patterns: { add: ['(', 'corp-[0-9]{4}'] } }),
    );
    const h = await started({ env: { PUB_KEY: 'public-test-key-1' }, configPath });
    await expect(h.result('public-test-key-1')).resolves.toBeUndefined();
    expect(text(await h.result('id corp-1234'))).toBe('id [REDACTED:custom-2]');
    expect(h.notifications.filter((n) => n.message.includes('invalid pattern'))).toHaveLength(1);
  });

  it('does nothing when disabled', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'redact-'));
    const configPath = join(dir, 'redact.json');
    writeFileSync(configPath, JSON.stringify({ enabled: false }));
    const h = await started({ configPath });
    await expect(h.result(GH)).resolves.toBeUndefined();
  });
});

describe('context', () => {
  it('redacts old tool results without touching others (9)', async () => {
    const h = await started({ env: { MY_TOKEN: OLD } });
    const messages = [
      { role: 'user', content: OLD },
      { role: 'toolResult', toolCallId: 'a', toolName: 'bash', content: [{ type: 'text', text: OLD }], isError: false },
    ];
    const reply = (await h.core.emit('context', { type: 'context', messages }, h.ctx)) as { messages: unknown[] };
    expect(reply.messages[0]).toStrictEqual(messages[0]);
    expect((reply.messages[1] as { content: unknown }).content).toStrictEqual([
      { type: 'text', text: '[REDACTED:env:MY_TOKEN]' },
    ]);
    expect(messages[1]?.content).toStrictEqual([{ type: 'text', text: OLD }]);
  });

  it('returns undefined when nothing changes and does not count', async () => {
    const h = await started({ env: { MY_TOKEN: OLD } });
    const messages = [
      {
        role: 'toolResult',
        toolCallId: 'a',
        toolName: 'bash',
        content: [{ type: 'text', text: 'fine' }],
        isError: false,
      },
    ];
    await expect(h.core.emit('context', { type: 'context', messages }, h.ctx)).resolves.toBeUndefined();
    await h.core.emit(
      'context',
      { type: 'context', messages: [{ ...messages[0], content: [{ type: 'text', text: OLD }] }] },
      h.ctx,
    );
    await h.core.emit('agent_settled', { type: 'agent_settled', aborted: false }, h.ctx);
    expect(h.core.entries).toStrictEqual([]);
  });
});

describe('placeholder guard', () => {
  it('blocks write and edit with placeholders (8)', async () => {
    const h = await started();
    const blocked = { block: true, reason: BLOCK_REASON };
    await expect(h.call('write', { path: 'a', content: 'k=[REDACTED:jwt]' })).resolves.toStrictEqual(blocked);
    await expect(
      h.call('edit', { path: 'a', edits: [{ oldText: 'x', newText: 'k=[REDACTED:env:A]' }] }),
    ).resolves.toStrictEqual(blocked);
  });

  it('allows ordinary writes and other tools', async () => {
    const h = await started();
    await expect(h.call('write', { path: 'a', content: 'hello' })).resolves.toBeUndefined();
    await expect(h.call('bash', { command: 'echo [REDACTED:x]' })).resolves.toBeUndefined();
  });
});

describe('audit and command', () => {
  it('appends counts at agent_settled only when they changed', async () => {
    const h = await started({ env: { MY_TOKEN: OLD } });
    await h.result(`${OLD} ${OLD}`);
    await h.core.emit('agent_settled', { type: 'agent_settled', aborted: false }, h.ctx);
    await h.core.emit('agent_settled', { type: 'agent_settled', aborted: false }, h.ctx);
    expect(h.core.entries).toStrictEqual([{ type: 'redact:count', data: { kind: 'env:MY_TOKEN', n: 2 } }]);
  });

  it('/redact shows counts and never a value (11)', async () => {
    const h = await started({ env: { MY_TOKEN: OLD }, files: { '/repo/.env': 'DB=dbvalue-12345' } });
    await h.result(OLD);
    await h.command('');
    const shown = h.notifications.map((n) => n.message).join('\n');
    expect(shown).toContain('env 1, .env files 1');
    expect(shown).toContain('env:MY_TOKEN 1');
    expect(shown).not.toContain(OLD);
    expect(shown).not.toContain('dbvalue-12345');
  });

  it('/redact test previews without counting', async () => {
    const h = await started({ env: { MY_TOKEN: OLD } });
    await h.command(`test key ${OLD}`);
    expect(h.notifications.at(-1)?.message).toBe('key [REDACTED:env:MY_TOKEN]');
    await h.core.emit('agent_settled', { type: 'agent_settled', aborted: false }, h.ctx);
    expect(h.core.entries).toStrictEqual([]);
  });

  it('/redact reload rebuilds the list', async () => {
    const files: Record<string, string> = {};
    const h = await started({ files });
    files['/repo/.env'] = 'LATE=late-value-123';
    await expect(h.result('late-value-123')).resolves.toBeUndefined();
    await h.command('reload');
    expect(text(await h.result('late-value-123'))).toBe('[REDACTED:dotenv:LATE]');
  });
});

describe('private keys end to end', () => {
  const BEGIN = '-----BEGIN PRIVATE KEY-----';
  const END = '-----END PRIVATE KEY-----';
  const BODY = ['FAKEKEYBODYLINEONE', 'FAKEKEYBODYLINETWO'];

  it('redacts a multi-line quoted PEM from .env without leaking the body', async () => {
    const dotenv = `JWT_KEY="${BEGIN}\n${BODY.join('\n')}\n${END}"\nOTHER=plain\n`;
    const h = await started({ files: { '/repo/.env': dotenv } });
    const out = text(await h.result(`cat:\n${BEGIN}\n${BODY.join('\n')}\n${END}\ndone`));
    expect(out).toBe('cat:\n[REDACTED:private-key]\ndone');
  });

  it('redacts a JSON-escaped PEM', async () => {
    const h = await started();
    const nl = String.raw`\n`;
    const json = `{"key":"${BEGIN}${nl}${BODY.join(nl)}${nl}${END}${nl}","ok":1}`;
    expect(text(await h.result(json))).toBe(`{"key":"[REDACTED:private-key]${nl}","ok":1}`);
  });

  it('redacts a truncated PEM to the end of the text', async () => {
    const h = await started();
    const out = text(await h.result(`head\n${BEGIN}\nProc-Type: 4,ENCRYPTED\nDEK-Info: X,00\n\n${BODY[0]}`));
    expect(out).toBe('head\n[REDACTED:private-key]');
  });

  it('does not leak the body when only an armour literal is a dotenv value', async () => {
    const h = await started({ files: { '/repo/.env': `K="${BEGIN}\n${BODY[0]}\n${END}"` } });
    const out = text(await h.result(`${BEGIN}\n${BODY[0]}\n${END}`));
    expect(out).not.toContain(BODY[0]);
  });
});

describe('end to end: urls and jwt', () => {
  const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJmYWtlIn0.c2lnbmF0dXJlZmFrZQ';

  it('redacts only the password of a url', async () => {
    const h = await started();
    expect(text(await h.result('postgres://app:hunter22pw@db/x'))).toBe('postgres://app:[REDACTED:url-password]@db/x');
  });

  it('redacts a password with an empty user', async () => {
    const h = await started();
    expect(text(await h.result('REDIS=redis://:pw-1234@cache:6379'))).toBe(
      'REDIS=redis://:[REDACTED:url-password]@cache:6379',
    );
  });

  it('redacts a password that contains a slash', async () => {
    const h = await started();
    expect(text(await h.result('url=mysql://root:ab/cd/ef@db:3306/app next'))).toBe(
      'url=mysql://root:[REDACTED:url-password]@db:3306/app next',
    );
  });

  it('redacts a jwt in a response', async () => {
    const h = await started();
    expect(text(await h.result(`{"token":"${JWT}"}`))).toBe('{"token":"[REDACTED:jwt]"}');
  });
});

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
