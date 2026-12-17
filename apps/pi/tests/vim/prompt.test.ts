import { describe, expect, test } from 'vitest';

import { vim } from '../harness/vim.ts';

const draft = 'foo |bar baz';

describe('keys only the prompt has', () => {
  test.for([
    ['gr', 'gr:1'],
    ['ga', 'ga:1'],
    ['gc', 'gc:1'],
    ['g/', 'g/:1'],
    [']m', ']m:1'],
    ['3[c', '[c:3'],
    ['2]e', ']e:2'],
  ])('%s opens the transcript reader', async ([keys = '', shortcut]) => {
    const run = await vim(draft, keys);
    expect(run.reader).toEqual([shortcut]);
    expect(run.state).toBe(draft);
  });

  test.for([
    ['<Space>m', 'app.model.select'],
    ['<Space>s', 'stash'],
    ['<Space>/', 'transcriptSearch'],
    ['zz', 'scroll:zz'],
    ['<C-d>', 'scroll:ctrl+d'],
    [']s', ']s'],
  ])('%s is handed to the extension', async ([keys = '', action]) => {
    const run = await vim(draft, keys);
    expect(run.actions).toEqual([action]);
    expect(run.state).toBe(draft);
  });

  test.fails('<Space><Space> opens the command palette', async () => {
    expect((await vim(draft, '<Space><Space>')).actions).toEqual(['palette']);
  });

  test('the leader does nothing with a key it does not know', async () => {
    const run = await vim(draft, '<Space>!');
    expect(run).toMatchObject({ actions: [], reader: [], state: draft });
  });

  test.for([
    ['<Space>d', '|'],
    ['<Space>f@', 'foo @@|bar baz [INSERT]'],
    ['Rx', 'foo |xar baz'],
  ])('%s edits the draft', async ([keys = '', state]) => {
    expect((await vim(draft, keys)).state).toBe(state);
  });
});

describe('prompt history', () => {
  const history = ['first', 'second'];

  test.for([
    ['k', '|second'],
    ['kk', '|first'],
    ['2k', '|first'],
    ['kkj', 'secon|d'],
    ['[p', '|second'],
  ])('%s browses it in NORMAL mode', async ([keys = '', state]) => {
    expect((await vim('|', keys, { history })).state).toBe(state);
  });
});

describe('the system clipboard', () => {
  test('is the unnamed register', async () => {
    expect((await vim(draft, 'yiw')).clipboard).toBe('bar');
    expect((await vim(draft, 'yy')).clipboard).toBe('foo bar baz\n');
    expect((await vim(draft, 'P', { clipboard: 'X ' })).state).toBe(
      'foo X| bar baz',
    );
  });

  test('is left alone by a named register', async () => {
    const run = await vim(draft, '"adiw"aP', { clipboard: 'kept' });
    expect(run).toMatchObject({ clipboard: 'kept', state: 'foo ba|r baz' });
  });

  test('keeps the draft when it cannot be written', async () => {
    const run = await vim(draft, 'dw', { clipboard: false });
    expect(run.state).toBe(draft);
  });

  test('is pasted as a code block by the leader', async () => {
    const run = await vim('|', '<Space>v', { clipboard: 'ls -la' });
    expect(run.state).toBe('```\nls -la\n``|`');
  });
});
