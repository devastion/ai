/* oxlint-disable eslint/require-await, typescript/require-await -- fakes of the async clipboard API resolve or reject without awaiting */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createCopyCode } from '../src/index.ts';
import { createHarness, entry, fenced, textMessage } from './fake-pi.ts';
import type { Harness, HarnessOptions } from './fake-pi.ts';

const REPLY_A = `${fenced('ts', 'a1')}\n\n${fenced('sh', 'a2')}`;
const REPLY_B = fenced('py', 'b1');

function setup(options: HarnessOptions = {}): Harness {
  const h = createHarness(options);
  createCopyCode(h.core.api, h.deps);
  h.setBranch([entry('e1', textMessage(REPLY_A)), entry('e2', textMessage(REPLY_B))]);
  return h;
}

describe('copy-code', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('does not label while streaming, labels once finished', async () => {
    const h = setup();
    await h.emit('session_start');

    expect(h.render(REPLY_A, { isStreaming: true })).toBe(REPLY_A);

    const labelled = h.render(REPLY_A);

    expect(labelled).toContain('*[1 · /code 1]*\n```ts');
    expect(labelled).toContain('*[2 · /code 2]*\n```sh');
    expect(h.render(REPLY_B, { messageId: 'e2' })).toContain('*[3 · /code 3]*');
  });

  it('leaves unknown text unchanged', async () => {
    const h = setup();
    await h.emit('session_start');

    expect(h.render(fenced('x', 'other'))).toBe(fenced('x', 'other'));
  });

  it('copies block 2 of 3 and says so', async () => {
    const h = setup();
    await h.command('2');

    expect(h.copied).toStrictEqual(['a2']);
    expect(h.notices).toStrictEqual([{ message: 'Copied block 2 (sh, 2 chars).', type: 'info' }]);
  });

  it('copies the last block for no argument and for last', async () => {
    const h = setup();
    await h.command('');
    await h.command('last');

    expect(h.copied).toStrictEqual(['b1', 'b1']);
  });

  it('warns about a missing block without touching the clipboard', async () => {
    const h = setup();
    await h.command('9');

    expect(h.copied).toStrictEqual([]);
    expect(h.notices).toStrictEqual([{ message: 'Block 9 does not exist (1–3).', type: 'warning' }]);
  });

  it('warns about bad arguments and an empty session', async () => {
    const h = setup();
    await h.command('x');
    h.setBranch([]);
    await h.command('');

    expect(h.notices.map((notice) => notice.message)).toStrictEqual([
      'Not a block number: x. Use /code, /code N or /code list.',
      'No code blocks in this session.',
    ]);
  });

  it('picks from /code list in the TUI, newest first', async () => {
    const h = setup({ choose: (options) => options[1] });
    await h.command('list');

    expect(h.selects[0]).toHaveLength(3);
    expect(h.copied).toStrictEqual(['a2']);
  });

  it('copies nothing when the picker is cancelled', async () => {
    const h = setup({ choose: () => '' });
    await h.command('list');

    expect([h.copied, h.notices]).toStrictEqual([[], []]);
  });

  it('posts the list outside the TUI', async () => {
    const h = setup({ mode: 'print' });
    await h.command('list');

    expect(h.selects).toStrictEqual([]);
    expect(h.notices[0]?.message.split('\n')[0]).toBe('[3] py, 1 line: b1');
  });

  it('renumbers after a branch switch', async () => {
    const h = setup();
    await h.emit('session_start');
    h.setBranch([entry('e2', textMessage(REPLY_B))]);
    await h.emit('session_tree');

    expect(h.render(REPLY_B)).toContain('*[1 · /code 1]*');
    expect(h.render(REPLY_A)).toBe(REPLY_A);
  });

  it('reports a clipboard failure', async () => {
    const h = setup({
      copy: async () => {
        throw new Error('xclip not installed');
      },
    });
    await h.command('1');

    expect(h.notices).toStrictEqual([{ message: 'Clipboard unavailable: xclip not installed.', type: 'error' }]);
  });

  it('returns the input when labelling throws', async () => {
    const h = setup({
      labelFences: () => {
        throw new Error('boom');
      },
    });
    await h.emit('session_start');

    expect(h.render(REPLY_A)).toBe(REPLY_A);
  });

  it('registers /code only', async () => {
    const h = setup();

    await expect(h.core.command('ccopy', '', h.ctx)).rejects.toThrow('no command ccopy');
    await expect(h.core.command('codeblocks', '', h.ctx)).rejects.toThrow('no command codeblocks');
  });

  it('labels a just-finished message before the entry is on the branch', async () => {
    const h = setup();
    await h.emit('session_start');
    const fresh = fenced('rs', 'fresh');
    await h.emit('message_end', { message: textMessage(fresh) });

    expect(h.render(fresh)).toContain('*[4 · /code 4]*');

    h.setBranch([
      entry('e1', textMessage(REPLY_A)),
      entry('e2', textMessage(REPLY_B)),
      entry('e3', textMessage(fresh)),
    ]);
    await vi.advanceTimersByTimeAsync(0);

    expect(h.render(fresh, { messageId: 'e3' })).toContain('*[4 · /code 4]*');

    await h.command('4');

    expect(h.copied).toStrictEqual(['fresh']);
  });

  it('suggests last, list and block numbers', async () => {
    const h = setup();
    await h.command('');
    const items = (await h.core.completions('code', '')) as Array<{ value: string }>;

    expect(items.map((item) => item.value)).toStrictEqual(['last', 'list', '3', '2', '1']);
  });
});
