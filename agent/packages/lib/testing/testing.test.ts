import { describe, expect, it } from 'vitest';

import { createFakePiCore, createUiRecord, deferred, recordingUi } from './index.ts';

describe('createFakePiCore', () => {
  it('runs handlers in order and returns the last defined result', async () => {
    const pi = createFakePiCore();
    const order: number[] = [];
    pi.api.on('tool_call', () => {
      order.push(1);
      return { block: true };
    });
    pi.api.on('tool_call', () => {
      order.push(2);
    });
    const result = await pi.emit('tool_call', {}, {});

    expect(order).toStrictEqual([1, 2]);
    expect(result).toStrictEqual({ block: true });
  });

  it('removes only the handler that unsubscribes', () => {
    const pi = createFakePiCore();
    const off = pi.api.on('input', () => ({ action: 'continue' }));
    pi.api.on('input', () => ({ action: 'continue' }));
    off();

    expect(pi.handlerCount('input')).toBe(1);
  });

  it('runs commands and completions, and rejects unknown ones', async () => {
    const pi = createFakePiCore();
    const seen: string[] = [];
    pi.api.registerCommand('go', {
      handler: async (args) => {
        seen.push(args);
        await Promise.resolve();
      },
      getArgumentCompletions: (prefix) => [{ value: prefix, label: prefix }],
    });
    await pi.command('go', 'now', {});

    await expect(pi.completions('go', 'x')).resolves.toStrictEqual([{ value: 'x', label: 'x' }]);
    await expect(pi.command('nope', '', {})).rejects.toThrow('no command nope');
    expect(seen).toStrictEqual(['now']);
  });

  it('records entries and tracks active tools', () => {
    const pi = createFakePiCore();
    pi.api.appendEntry('t', { a: 1 });
    pi.api.setActiveTools(['read']);

    expect(pi.entries).toStrictEqual([{ type: 't', data: { a: 1 } }]);
    expect(pi.api.getActiveTools()).toStrictEqual(['read']);
  });

  it('lets options.api override defaults', () => {
    const pi = createFakePiCore({ api: { getAllTools: () => [{ name: 'x' }] } });

    expect(pi.api.getAllTools()).toStrictEqual([{ name: 'x' }]);
  });
});

describe('recordingUi', () => {
  it('records notifications and statuses', () => {
    const record = createUiRecord();
    const ui = recordingUi(record);
    ui.notify('hi', 'warning');
    ui.setStatus('k', 'v');

    expect(record.notifications).toStrictEqual([{ message: 'hi', type: 'warning' }]);
    expect(record.statuses.get('k')).toBe('v');
  });
});

describe('deferred', () => {
  it('resolves by hand', async () => {
    const pending = deferred<number>();
    pending.resolve(3);

    await expect(pending.promise).resolves.toBe(3);
  });
});
