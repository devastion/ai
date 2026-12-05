import { createFakePiCore, createUiRecord, recordingUi } from '@devastion/pi-lib/testing';
import { describe, expect, it, vi } from 'vitest';

import bookmark from '../src/index.ts';

function setup() {
  const core = createFakePiCore({ api: { getSettings: () => ({}) } });
  const record = createUiRecord();
  const select = vi.fn<(title: string, options: string[]) => Promise<string | undefined>>();
  const editor = vi.fn<() => Promise<string | undefined>>();
  const navigateTree = vi.fn<() => Promise<{ cancelled: boolean }>>().mockResolvedValue({ cancelled: false });
  const entries = [
    { id: 'a', type: 'message', message: { role: 'assistant', content: [{ type: 'text', text: 'First\nmessage' }] } },
    { id: 'b', type: 'message', message: { role: 'assistant', content: [{ type: 'text', text: 'Sibling branch' }] } },
    { id: 'c', type: 'message', message: { role: 'assistant', content: [] } },
  ];
  const labels = new Map([
    ['a', 'same'],
    ['b', 'same'],
  ]);
  const ctx = {
    hasUI: true,
    sessionManager: { getEntries: () => entries, getLabel: (id: string) => labels.get(id) },
    ui: { ...recordingUi(record), select, editor },
    navigateTree,
  };
  bookmark(core.api);
  return { core, ctx, record, select, editor, navigateTree, labels };
}

describe('bookmarks', () => {
  it('lists labeled entries from all branches with distinct readable previews and navigates to the selected one', async () => {
    const t = setup();
    t.select
      .mockImplementationOnce((_title, options) => Promise.resolve(options[1]))
      .mockResolvedValueOnce('Summarize');
    await t.core.command('bookmarks', '', t.ctx);

    expect(t.select).toHaveBeenNthCalledWith(1, 'Bookmarks', ['1. same — First message', '2. same — Sibling branch']);
    expect(t.navigateTree).toHaveBeenCalledWith('b', { summarize: true });
  });

  it('honors selection and summary cancellation without navigating', async () => {
    const t = setup();
    await t.core.command('bookmarks', '', t.ctx);
    t.select.mockImplementationOnce((_title, options) => Promise.resolve(options[0]));
    await t.core.command('bookmarks', '', t.ctx);

    expect(t.navigateTree).not.toHaveBeenCalled();
  });

  it('re-prompts after cancelling custom instructions and reports cancelled navigation', async () => {
    const t = setup();
    t.select
      .mockImplementationOnce((_title, options) => Promise.resolve(options[0]))
      .mockResolvedValueOnce('Summarize with custom prompt')
      .mockResolvedValueOnce('No summary');
    t.navigateTree.mockResolvedValueOnce({ cancelled: true });
    await t.core.command('bookmarks', '', t.ctx);

    expect(t.navigateTree).toHaveBeenCalledWith('a', { summarize: false });
    expect(t.record.notifications.at(-1)).toStrictEqual({ message: 'Navigation cancelled', type: 'info' });
  });

  it('handles no UI, no labels and navigation errors', async () => {
    const t = setup();
    t.ctx.hasUI = false;
    await t.core.command('bookmarks', '', t.ctx);

    expect(t.select).not.toHaveBeenCalled();

    t.ctx.hasUI = true;
    t.labels.clear();
    await t.core.command('bookmarks', '', t.ctx);

    expect(t.record.notifications.at(-1)).toStrictEqual({
      message: 'No labeled entries in this session',
      type: 'info',
    });

    t.labels.set('a', 'label');
    t.select
      .mockImplementationOnce((_title, options) => Promise.resolve(options[0]))
      .mockResolvedValueOnce('No summary');
    t.navigateTree.mockRejectedValueOnce(new Error('busy'));
    await t.core.command('bookmarks', '', t.ctx);

    expect(t.record.notifications.at(-1)).toStrictEqual({
      message: 'Could not navigate bookmarks: busy',
      type: 'error',
    });
  });
});
