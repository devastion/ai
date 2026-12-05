import { describe, expect, it } from 'vitest';

import askUser from '../src/index.ts';
import { createContext, createFakePi, createFakeUi } from './fake-pi.ts';

const params = { action: 'Delete a file', target: '/tmp/example' };

describe('registered request_approval', () => {
  it.each(['tui', 'rpc'])('fails closed in %s even with malicious answers', async (mode) => {
    const pi = createFakePi();
    askUser(pi.api);
    const ui = createFakeUi();
    ui.selectAnswers.push('Approve once');
    const ctx = createContext(ui, { mode });
    const tool = pi.tool('request_approval');

    expect(tool.defaultActive).toStrictEqual(false);

    const result = await tool.execute('id', params, undefined, undefined, ctx);

    expect(result.details).toStrictEqual({ status: 'unavailable', ...params });
    expect(result.structuredContent).toStrictEqual(result.details);
    expect(result.content[0]?.text).toContain('no verified presentation capability');
    expect(ui.selects).toHaveLength(0);
    expect(ui.dialogs).toHaveLength(0);
    expect(ui.selectAnswers).toStrictEqual(['Approve once']);

    for (const invalid of [null, {}, { ...params, action: '\n' }, { ...params, extra: 'x' }]) {
      await expect(tool.execute('id', invalid, undefined, undefined, ctx)).rejects.toThrow('request_approval:');
    }
  });
});
