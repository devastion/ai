import { describe, expect, it } from 'vitest';

import { setup } from './fake-pi.ts';

const TOOL = '__TOOL_NAME__';

describe('__NAME__', () => {
  it('adds an item through the tool and shows it through the command', async () => {
    const { core, ctx, tool, ui } = setup();
    const result = await tool.execute('call-1', { text: 'first' }, undefined, undefined, ctx);
    await core.command('__NAME__', '', ctx);

    expect(result.details).toStrictEqual({ items: ['first'] });
    expect(result.content[0]?.text).toBe('1. first');
    expect(ui.notifications).toStrictEqual([{ message: 'first', type: 'info' }]);
  });

  it('rejects empty input', async () => {
    const { ctx, tool } = setup();

    await expect(tool.execute('call-1', { text: '  ' }, undefined, undefined, ctx)).rejects.toThrow(
      'text must not be empty',
    );
  });

  it('rebuilds state from the latest valid tool result on start and tree navigation', async () => {
    const branch = [
      { type: 'message', message: { role: 'toolResult', toolName: TOOL, details: { items: ['old'] } } },
      { type: 'message', message: { role: 'toolResult', toolName: TOOL, details: { items: ['invalid', 1] } } },
    ];
    const { core, ctx, tool } = setup(branch);
    await core.emit('session_start', { reason: 'resume' }, ctx);
    const first = await tool.execute('call-1', { text: 'new' }, undefined, undefined, ctx);
    branch.push({ type: 'message', message: { role: 'toolResult', toolName: TOOL, details: { items: ['fork'] } } });
    await core.emit('session_tree', {}, ctx);
    const second = await tool.execute('call-2', { text: 'latest' }, undefined, undefined, ctx);

    expect(first.details).toStrictEqual({ items: ['old', 'new'] });
    expect(second.details).toStrictEqual({ items: ['fork', 'latest'] });
  });
});
