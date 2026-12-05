import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { createHarness, summaryData } from './fake-pi.ts';

type H = ReturnType<typeof createHarness>;

async function oneCall(h: H): Promise<void> {
  await h.request({});
  await h.stream({ type: 'content_block_delta' });
  await h.end();
}

function sessionFiles(h: H): string[] {
  const dir = join(h.dir, 'sess-1');
  return existsSync(dir) ? readdirSync(dir).toSorted() : [];
}

describe('debug-provider session state', () => {
  it('takes the counter from the highest capture on any branch', async () => {
    const h = createHarness();
    h.otherBranches.push({
      type: 'debug-provider:capture',
      data: summaryData(12),
    });
    h.core.entries.push({ type: 'debug-provider:state', data: { on: true, request: false } });
    await h.emit('session_start');
    await oneCall(h);

    expect(sessionFiles(h)).toStrictEqual(['13-anthropic-claude-x.jsonl']);
  });

  it('ignores stream events when no request opened a buffer', async () => {
    const h = createHarness();
    await h.emit('session_start');
    await h.command('on');
    await h.stream({ a: 1 });
    await h.end();

    expect(h.captures()).toStrictEqual([]);
    expect([existsSync(h.dir)]).toStrictEqual([false]);
  });

  it('shows request capture as pending while off, and rejects extra words', async () => {
    const h = createHarness();
    await h.emit('session_start');
    await h.command('on --request');
    await h.command('off');
    await h.command('status');

    expect(h.notifications.at(-1)?.message).toContain('request capture: on (when capturing)');

    await h.command('off --request');

    expect(h.notifications.at(-1)?.type).toBe('warning');
    expect(h.notifications.at(-1)?.message).toContain('Usage');

    await h.command('on junk');

    expect(h.notifications.at(-1)?.message).toContain('Usage');
    expect(h.statuses.get('debug-provider')).toBeUndefined();
  });
});
