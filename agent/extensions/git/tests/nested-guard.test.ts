import { describe, expect, it } from 'vitest';

import { Interceptor } from '../../guard/src/intercept.ts';
import { GuardState } from '../../guard/src/state.ts';
import { createContext, createFakeUi } from '../../guard/tests/fake-pi.ts';
import { createHarness } from '../../readonly/tests/fake-pi.ts';

describe('nested tool gate prerequisite (simulated host)', () => {
  it('applies guard and readonly decisions to explicitly dispatched nested calls', async () => {
    const h = await createHarness({ allTools: ['bash', 'outer'], config: { allowTools: ['outer'] } });
    await h.start();
    const state = new GuardState();
    state.config = {
      ...state.config,
      rules: [
        ...state.config.rules,
        {
          id: 'test.sentinel',
          kind: 'shell',
          action: 'deny',
          match: ['DENIED_SENTINEL'],
          reason: 'test deny',
          source: 'global',
        },
      ],
    };
    const guard = new Interceptor(
      state,
      () => {
        /* no audit sink in this simulation */
      },
      () => {
        /* no metrics sink in this simulation */
      },
    );
    const guardCtx = createContext(createFakeUi());
    const observed: Array<{ toolName: string; toolCallId: string; parentToolCallId?: string }> = [];
    const executed: string[] = [];

    async function dispatch(
      toolName: string,
      input: { command: string },
      toolCallId: string,
      parentToolCallId?: string,
    ) {
      const event = {
        type: 'tool_call',
        toolName,
        input,
        toolCallId,
        ...(parentToolCallId === undefined ? {} : { parentToolCallId }),
      };
      observed.push(event);
      const blocked = (await guard.onToolCall(event, guardCtx)) ?? (await h.core.emit('tool_call', event, h.ctx()));
      if (blocked !== undefined) {
        return blocked;
      }
      if (toolName === 'bash') {
        executed.push(input.command);
      }
      return null;
    }

    await expect(dispatch('outer', { command: '' }, 'outer-1')).resolves.toBeNull();
    await expect(dispatch('bash', { command: 'echo ALLOWED_SENTINEL' }, 'nested-1', 'outer-1')).resolves.toBeNull();

    const denied = await dispatch('bash', { command: 'echo DENIED_SENTINEL' }, 'nested-2', 'outer-1');

    expect(denied).toMatchObject({ block: true });

    expect(JSON.stringify(denied)).toContain('test.sentinel');

    await h.command('on');

    await expect(dispatch('outer', { command: '' }, 'outer-2')).resolves.toBeNull();

    const readonly = await dispatch('bash', { command: 'touch readonly-sentinel' }, 'nested-3', 'outer-2');

    expect(readonly).toMatchObject({ block: true });

    expect(JSON.stringify(readonly)).toContain('Plan mode');

    expect(executed).toStrictEqual(['echo ALLOWED_SENTINEL']);

    expect(observed.filter((event) => event.toolName === 'bash').map((event) => event.parentToolCallId)).toStrictEqual([
      'outer-1',
      'outer-1',
      'outer-2',
    ]);
  });
});
