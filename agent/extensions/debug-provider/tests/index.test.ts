/* oxlint-disable unicorn/no-null -- the summary uses null for absent values */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { realFs } from '../src/store.ts';
import type { StoreFs } from '../src/store.ts';
import { createHarness, summaryData } from './fake-pi.ts';

type H = ReturnType<typeof createHarness>;

async function oneCall(
  h: H,
  events: unknown[] = [{ type: 'message_start' }, { type: 'content_block_delta' }],
): Promise<void> {
  await h.request({ system: 'sys', messages: [] });
  h.advance(100);
  for (const data of events) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- events arrive in order
    await h.stream(data);
  }
  h.advance(100);
  await h.end();
}

function sessionFiles(h: H, session = 'sess-1'): string[] {
  const dir = join(h.dir, session);
  return existsSync(dir) ? readdirSync(dir).toSorted() : [];
}

function lines(path: string): unknown[] {
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as unknown);
}

describe('debug-provider extension', () => {
  it('captures nothing while off', async () => {
    const h = createHarness();
    await h.emit('session_start');
    await oneCall(h);
    expect([existsSync(h.dir)]).toStrictEqual([false]);
    expect(h.core.entries).toStrictEqual([]);
  });

  it('writes one file and one entry for one call', async () => {
    const h = createHarness();
    await h.emit('session_start');
    await h.command('on');
    await oneCall(h);
    expect(sessionFiles(h)).toStrictEqual(['1-anthropic-claude-x.jsonl']);
    const [header, first, , footer] = lines(join(h.dir, 'sess-1', '1-anthropic-claude-x.jsonl'));
    expect(header).toMatchObject({ provider: 'anthropic', api: 'anthropic-messages', model: 'claude-x' });
    expect(first).toStrictEqual({ ms: 100, data: { type: 'message_start' } });
    expect(footer).toMatchObject({ summary: { n: 1, events: 2 } });
    expect(h.captures()).toHaveLength(1);
    expect(h.captures()[0]?.data).toMatchObject({ n: 1, ttftMs: 100, toolCalls: ['read'] });
  });

  it('keeps two assistant messages of one turn apart without losing events', async () => {
    const h = createHarness();
    await h.emit('session_start');
    await h.command('on');
    await h.emit('turn_start');
    await oneCall(h, [{ a: 1 }, { a: 2 }, { a: 3 }]);
    await oneCall(h, [{ b: 1 }, { b: 2 }]);
    await h.emit('turn_end');
    expect(sessionFiles(h)).toStrictEqual(['1-anthropic-claude-x.jsonl', '2-anthropic-claude-x.jsonl']);
    expect(h.captures().map((entry) => (entry.data as { events: number }).events)).toStrictEqual([3, 2]);
  });

  it('puts no message text, event data or request content in the entry', async () => {
    const h = createHarness();
    await h.emit('session_start');
    await h.command('on --request');
    await oneCall(h, [{ type: 'content_block_delta', delta: { text: 'EVENT_SECRET' } }]);
    const entries = JSON.stringify(h.core.entries);
    expect(entries).not.toContain('EVENT_SECRET');
    expect(entries).not.toContain('SECRET REPLY TEXT');
    expect(entries).not.toContain('SECRET_ARG');
    expect(entries).not.toContain('"sys"');
  });

  it('truncates at the event cap and keeps the exact count', async () => {
    const h = createHarness();
    await h.emit('session_start');
    await h.command('on');
    await h.request({});
    for (let i = 0; i < 25_000; i += 1) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- events arrive in order
      await h.stream({ i });
    }
    await h.end();
    expect(h.captures()[0]?.data).toMatchObject({ events: 25_000, truncated: true });
    const written = lines(join(h.dir, 'sess-1', '1-anthropic-claude-x.jsonl'));
    expect(written).toHaveLength(20_000 + 2);
  });

  it('writes the request file only when request capture is on and stores the payload verbatim', async () => {
    const h = createHarness();
    await h.emit('session_start');
    await h.command('on --request');
    await h.request({ messages: [{ role: 'user', content: 'my key is sk-SECRET-123' }] });
    await h.stream({});
    await h.end();
    expect(sessionFiles(h)).toStrictEqual(['1-anthropic-claude-x.jsonl', '1-request.json']);
    // Documents that captures are not redacted.
    expect(readFileSync(join(h.dir, 'sess-1', '1-request.json'), 'utf8')).toContain('sk-SECRET-123');
    expect(h.captures()[0]?.data).toMatchObject({ requestFile: join(h.dir, 'sess-1', '1-request.json') });
  });

  it('warns about secrets when request capture is switched on and never returns a payload', async () => {
    const h = createHarness();
    await h.emit('session_start');
    await h.command('on --request');
    expect(h.notifications.at(-1)?.message).toContain('redact only covers tool results');
    await expect(h.request({ a: 1 })).resolves.toBeUndefined();
  });

  it('keeps the summary with null files and warns once when the write fails', async () => {
    const fs: StoreFs = {
      ...realFs,
      writeFile: async () => {
        await Promise.resolve();
        throw new Error('disk full');
      },
    };
    const h = createHarness({ fs });
    await h.emit('session_start');
    await h.command('on --request');
    await oneCall(h);
    await oneCall(h);
    expect(h.captures().map((entry) => entry.data)).toMatchObject([
      { n: 1, file: null, requestFile: null },
      { n: 2, file: null, requestFile: null },
    ]);
    expect(h.notifications.filter((n) => n.type === 'warning' && n.message.includes('cannot write'))).toHaveLength(1);
  });

  it('discards the open buffer on off and writes nothing at message_end', async () => {
    const h = createHarness();
    await h.emit('session_start');
    await h.command('on');
    await h.request({});
    await h.stream({ a: 1 });
    await h.command('off');
    await h.end();
    expect([existsSync(h.dir)]).toStrictEqual([false]);
    expect(h.captures()).toStrictEqual([]);
  });

  it('toggles without an argument and shows the status line only while on', async () => {
    const h = createHarness();
    await h.emit('session_start');
    await h.command('');
    expect(h.statuses.get('debug-provider')).toBe('⚙ capture');
    await h.command('');
    expect(h.statuses.get('debug-provider')).toBeUndefined();
    expect(h.core.entries.filter((entry) => entry.type === 'debug-provider:state')).toHaveLength(2);
  });

  it('restores the saved state on session_start and session_tree', async () => {
    const h = createHarness();
    await h.emit('session_start');
    await h.command('on --request');
    await h.emit('session_start');
    expect(h.statuses.get('debug-provider')).toBe('⚙ capture');
    await h.command('off');
    await h.emit('session_tree');
    expect(h.statuses.get('debug-provider')).toBeUndefined();
  });

  it('continues the counter from the highest capture entry of the branch', async () => {
    const h = createHarness();
    h.core.entries.push(
      {
        type: 'debug-provider:capture',
        data: summaryData(7),
      },
      { type: 'debug-provider:state', data: { on: true, request: false } },
    );
    await h.emit('session_start');
    await oneCall(h);
    expect(sessionFiles(h)).toStrictEqual(['8-anthropic-claude-x.jsonl']);
  });

  it('captures from the first request with --debug-provider, before any command', async () => {
    const h = createHarness({ flag: true });
    await h.emit('session_start');
    expect(h.statuses.get('debug-provider')).toBe('⚙ capture');
    await oneCall(h);
    expect(h.captures()).toHaveLength(1);
    expect(h.core.entries.filter((entry) => entry.type === 'debug-provider:state')).toStrictEqual([]);
  });

  it('lets off stop a flag-enabled capture', async () => {
    const h = createHarness({ flag: true });
    await h.emit('session_start');
    await h.command('off');
    await oneCall(h);
    expect(h.captures()).toStrictEqual([]);
  });

  it('turns request capture on by default when the config says so', async () => {
    const h = createHarness({ config: { captureRequest: true } });
    await h.emit('session_start');
    await h.command('on');
    await oneCall(h);
    expect(sessionFiles(h)).toContain('1-request.json');
  });

  it('deletes session directories older than the retention and nothing else', async () => {
    const h = createHarness();
    const old = join(h.dir, 'old-session');
    mkdirSync(old, { recursive: true });
    writeFileSync(join(old, 'x.jsonl'), 'x');
    const when = new Date(Date.now() - 4 * 86_400_000);
    utimesSync(old, when, when);
    h.advance(Date.now() - h.clock.now);
    const other = join(h.dir, 'notes.txt');
    writeFileSync(other, 'x');
    utimesSync(other, when, when);
    await h.emit('session_start');
    expect([existsSync(old)]).toStrictEqual([false]);
    expect([existsSync(other)]).toStrictEqual([true]);
  });

  it('reports a cache miss with the first differing part in `last`', async () => {
    const h = createHarness();
    await h.emit('session_start');
    await h.command('on --request');
    await h.request({ system: 'one', messages: [] });
    await h.stream({});
    await h.end({
      usage: { input: 10, output: 5, cacheRead: 900, cacheWrite: 0, totalTokens: 915, cost: { total: 0 } },
    });
    await h.request({ system: 'two', messages: [] });
    await h.stream({});
    await h.end({
      usage: { input: 1200, output: 5, cacheRead: 0, cacheWrite: 0, totalTokens: 1205, cost: { total: 0 } },
    });
    await h.command('last');
    const text = h.notifications.at(-1)?.message ?? '';
    expect(text).toContain('Cache miss: the prompt prefix changed.');
    expect(text).toContain('system prompt');
  });

  it('reports status, path and usage hints', async () => {
    const h = createHarness();
    await h.emit('session_start');
    await h.command('status');
    expect(h.notifications.at(-1)?.message).toContain('debug-provider: off');
    await h.command('path');
    expect(h.notifications.at(-1)?.message).toBe(join(h.dir, 'sess-1'));
    await h.command('last');
    expect(h.notifications.at(-1)?.message).toContain('no captures');
    await h.command('bogus');
    expect(h.notifications.at(-1)?.type).toBe('warning');
    await expect(h.core.completions('debug-provider', 'o')).resolves.toMatchObject([{ value: 'on' }, { value: 'off' }]);
  });

  it('creates the session directory with mode 0700', async () => {
    const h = createHarness();
    await h.emit('session_start');
    await h.command('on');
    await oneCall(h);
    // oxlint-disable-next-line no-bitwise -- file mode bits
    expect(statSync(join(h.dir, 'sess-1')).mode & 0o777).toBe(0o700);
  });
});
