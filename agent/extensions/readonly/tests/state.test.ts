import { describe, expect, it } from 'vitest';

import { createHarness, verdict } from './fake-pi.ts';

const PLAN_TOOLS = [
  'read',
  'grep',
  'find',
  'ls',
  'bash',
  'submit_plan',
  'ask_user',
  'web_search',
  'Agent',
  'get_subagent_result',
  'list_subagents',
];

function stateEntry(active: boolean, savedTools: string[]): unknown {
  return { type: 'custom', customType: 'readonly:state', data: { active, savedTools } };
}

describe('enter and leave', () => {
  it('limits the active tools to the plan tools and records the saved ones', async () => {
    const h = await createHarness({ activeTools: ['read', 'edit', 'bash'] });
    await h.start();
    await h.command('on');

    expect([...h.core.activeTools].toSorted()).toStrictEqual([...PLAN_TOOLS].toSorted());
    expect(h.stateEntries().at(-1)?.data).toStrictEqual({
      active: true,
      savedTools: ['read', 'edit', 'bash'],
    });
    expect(h.status()).toBe('⏸ plan');
    expect(h.statusEvents).toStrictEqual([{ active: false }, { active: true }]);
  });

  it('only names registered tools', async () => {
    const h = await createHarness({ allTools: ['read', 'edit'] });
    await h.start();
    await h.command('on');

    expect(h.core.activeTools).toStrictEqual(['read', 'submit_plan'].filter((name) => h.names.includes(name)));
  });

  it('restores the saved tools on leave and never submit_plan', async () => {
    const h = await createHarness({ activeTools: ['read', 'edit', 'bash'] });
    await h.start();
    await h.command('on');
    await h.command('off');

    expect(h.core.activeTools).toStrictEqual(['read', 'edit', 'bash']);
    expect(h.status()).toBeUndefined();
    expect(h.stateEntries().at(-1)?.data).toStrictEqual({ active: false, savedTools: [] });
    expect(h.statusEvents.at(-1)).toStrictEqual({ active: false });
  });

  it('keeps tools another extension activated meanwhile, if registered', async () => {
    const h = await createHarness({ activeTools: ['read', 'edit'], allTools: ['read', 'edit', 'late', 'bash'] });
    await h.start();
    await h.command('on');
    h.core.activeTools = [...h.core.activeTools, 'late', 'gone'];
    await h.command('off');

    expect(h.core.activeTools).toStrictEqual(['read', 'edit', 'late']);
  });

  it('drops a saved tool that is no longer registered', async () => {
    const h = await createHarness({ activeTools: ['read', 'removed'] });
    await h.start();
    await h.command('on');
    await h.command('off');

    expect(h.core.activeTools).toStrictEqual(['read']);
  });

  it('is idempotent', async () => {
    const h = await createHarness();
    await h.start();
    await h.command('on');
    await h.command('on');

    expect(h.stateEntries()).toHaveLength(1);

    await h.command('off');
    await h.command('off');

    expect(h.stateEntries()).toHaveLength(2);
  });
});

describe('following the branch', () => {
  it('re-applies plan mode on resume and off restores the pre-plan tools', async () => {
    const h = await createHarness({
      branch: [stateEntry(true, ['read', 'edit', 'bash'])],
      activeTools: ['read', 'edit', 'bash', 'write'],
    });
    await h.start('resume');

    expect([...h.core.activeTools].toSorted()).toStrictEqual([...PLAN_TOOLS].toSorted());
    expect(h.status()).toBe('⏸ plan');
    await expect(verdict(h, 'edit', {})).resolves.toBe('block');

    await h.command('off');

    expect(h.core.activeTools).toStrictEqual(['read', 'edit', 'bash']);
  });

  it('turns plan mode off on session_tree to a branch without an entry', async () => {
    const h = await createHarness({ activeTools: ['read', 'edit'] });
    await h.start();
    await h.command('on');
    // Switch the live harness to a branch that has no readonly entry.
    h.core.entries.length = 0;
    await h.tree();

    expect(h.core.activeTools).toStrictEqual(['read', 'edit']);
    expect(h.status()).toBeUndefined();
    expect(h.stateEntries()).toHaveLength(0);
  });

  it('turns plan mode on on session_tree to a branch where it is on', async () => {
    const h = await createHarness({ activeTools: ['read', 'edit'] });
    await h.start();
    h.core.entries.push({ type: 'readonly:state', data: { active: true, savedTools: ['read', 'edit'] } });
    await h.tree();

    expect(h.status()).toBe('⏸ plan');
    await expect(verdict(h, 'edit', {})).resolves.toBe('block');
  });

  it('uses the newest entry, past other entry types such as compaction', async () => {
    const h = await createHarness({
      branch: [stateEntry(true, ['read']), { type: 'compaction', summary: 's' }, { type: 'message', message: {} }],
    });
    await h.start('resume');

    expect(h.status()).toBe('⏸ plan');

    const off = await createHarness({
      branch: [stateEntry(true, ['read']), stateEntry(false, []), { type: 'compaction', summary: 's' }],
    });
    await off.start('resume');

    expect(off.status()).toBeUndefined();
  });

  it('falls back to the previous valid state entry when the newest is malformed', async () => {
    const h = await createHarness({
      branch: [stateEntry(true, ['read']), { type: 'custom', customType: 'readonly:state', data: { active: 'yes' } }],
    });
    await h.start('resume');

    expect(h.status()).toBe('⏸ plan');
  });

  it('ignores a malformed state entry', async () => {
    const h = await createHarness({
      branch: [{ type: 'custom', customType: 'readonly:state', data: { active: 'yes' } }],
    });
    await h.start('resume');

    expect(h.status()).toBeUndefined();
  });
});

describe('--plan', () => {
  it('turns plan mode on at startup', async () => {
    const h = await createHarness({ flags: { plan: true } });
    await h.start('startup');

    expect(h.status()).toBe('⏸ plan');
    expect(h.stateEntries()).toHaveLength(1);
  });

  it.each(['resume', 'new', 'fork', 'reload'])('is ignored on session_start reason %s', async (reason) => {
    const h = await createHarness({ flags: { plan: true } });
    await h.start(reason);

    expect(h.status()).toBeUndefined();
  });

  it('is off without the flag', async () => {
    const h = await createHarness();
    await h.start('startup');

    expect(h.status()).toBeUndefined();
  });
});
