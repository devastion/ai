import { createFakePiCore, createUiRecord, recordingUi } from '@devastion/pi-lib/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import bookmark from '../src/index.ts';

function setup(branch: unknown[], setLabel = vi.fn<(id: string, label: string) => void>()) {
  const core = createFakePiCore({ api: { setLabel } });
  const record = createUiRecord();
  const ctx = { sessionManager: { getBranch: () => branch }, ui: recordingUi(record), hasUI: false };
  bookmark(core.api);
  return { core, ctx, record, setLabel };
}

function assistant(id: string) {
  return { type: 'message', id, message: { role: 'assistant' } };
}

describe('bookmark', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('labels the latest assistant on the active branch and replaces its label', async () => {
    const labels = new Map<string, string>();
    const setLabel = vi.fn<(id: string, label: string) => void>((id, label) => {
      labels.set(id, label);
    });
    const t = setup(
      [assistant('first'), assistant('active'), { type: 'message', message: { role: 'user' } }],
      setLabel,
    );
    await t.core.command('bookmark', '  first label  ', t.ctx);
    await t.core.command('bookmark', 'replacement', t.ctx);

    expect([...labels]).toStrictEqual([['active', 'replacement']]);
    expect(setLabel).toHaveBeenNthCalledWith(1, 'active', 'first label');
  });

  it('uses a timestamp for a blank label', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1234);
    const t = setup([assistant('a')]);
    await t.core.command('bookmark', '  ', t.ctx);

    expect(t.setLabel).toHaveBeenCalledWith('a', 'bookmark-1234');
  });

  it('warns without an assistant, even if a sibling has one', async () => {
    const t = setup([{ type: 'message', message: { role: 'user' } }]);
    Object.assign(t.ctx.sessionManager, { getEntries: () => [assistant('sibling')] });
    await t.core.command('bookmark', '', t.ctx);

    expect(t.setLabel).not.toHaveBeenCalled();
    expect(t.record.notifications.at(-1)).toStrictEqual({
      message: 'No assistant message to bookmark on this branch',
      type: 'warning',
    });
  });

  it('reports label and branch errors', async () => {
    const t = setup(
      [assistant('a')],
      vi.fn(() => {
        throw new Error('write failed');
      }),
    );
    await t.core.command('bookmark', 'name', t.ctx);

    expect(t.record.notifications.at(-1)).toStrictEqual({ message: 'Could not bookmark: write failed', type: 'error' });

    t.ctx.sessionManager.getBranch = () => {
      throw new Error('branch failed');
    };
    await t.core.command('bookmark', 'name', t.ctx);

    expect(t.record.notifications.at(-1)).toStrictEqual({
      message: 'Could not bookmark: branch failed',
      type: 'error',
    });
  });
});
