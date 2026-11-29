import { describe, expect, it } from 'vitest';

import extension, { stateFromBranch } from '../src/index.ts';
import { createFakeContext, createFakePi } from './fake-pi.ts';

const TOOL = '__TOOL_NAME__';

function load(branch: unknown[] = []) {
  const fake = createFakePi();
  extension(fake.pi);
  const ctx = createFakeContext({ branch });
  return { fake, ctx };
}

describe('__NAME__', () => {
  it('registers the tool and the command', () => {
    const { fake } = load();
    expect(fake.tools.has(TOOL)).toBe(true);
    expect(fake.commands.has('__NAME__')).toBe(true);
  });

  it('execute adds an item and returns the full list', async () => {
    const { fake, ctx } = load();
    await fake.emit('session_start', { reason: 'startup' }, ctx);
    const result = await fake.tool(TOOL).execute('call-1', { text: 'first' }, undefined, undefined, ctx);
    expect(result.details).toEqual({ items: ['first'] });
    expect(result.content[0]?.text).toBe('1. first');
  });

  it('execute throws on empty input', async () => {
    const { fake, ctx } = load();
    await expect(fake.tool(TOOL).execute('call-1', { text: '  ' }, undefined, undefined, ctx)).rejects.toThrow(
      /must not be empty/,
    );
  });

  it('state is rebuilt from the branch on session_start', async () => {
    const branch = [
      { type: 'message', message: { role: 'toolResult', toolName: TOOL, details: { items: ['old'] } } },
      { type: 'message', message: { role: 'toolResult', toolName: TOOL, details: { items: ['old', 'newer'] } } },
    ];
    expect(stateFromBranch(branch)).toEqual({ items: ['old', 'newer'] });

    const { fake, ctx } = load(branch);
    await fake.emit('session_start', { reason: 'resume' }, ctx);
    const result = await fake.tool(TOOL).execute('call-2', { text: 'latest' }, undefined, undefined, ctx);
    expect(result.details).toEqual({ items: ['old', 'newer', 'latest'] });
  });
});
