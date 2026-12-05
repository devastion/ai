import { describe, expect, it } from 'vitest';

import { createHarness, verdict } from './fake-pi.ts';

const PROMPT = `<readonly>
Plan mode is on. You can read and search but not change files, run builds, or start agents that write. Explore what you need, ask the user (ask_user) for decisions only they can make, then call submit_plan. Never say you changed something. Don't write code beyond short snippets that illustrate a step.
</readonly>`;

describe('registration', () => {
  it('registers the flag, command, shortcut and tool', async () => {
    const h = await createHarness();

    expect(h.flagNames).toStrictEqual(['plan']);
    expect(h.shortcuts.map((s) => s.shortcut)).toStrictEqual(['ctrl+alt+p']);
    expect([...h.core.tools.keys()]).toContain('submit_plan');
    await expect(h.core.completions('readonly', 's')).resolves.toStrictEqual([
      expect.objectContaining({ value: 'status' }),
      expect.objectContaining({ value: 'show' }),
    ]);
  });

  it('uses the configured shortcut', async () => {
    const h = await createHarness({ config: { shortcut: 'ctrl+shift+p' } });

    expect(h.shortcuts.map((s) => s.shortcut)).toStrictEqual(['ctrl+shift+p']);
  });

  it('registers the tool_call gate after the other handlers', async () => {
    const h = await createHarness();

    expect(h.core.handlerCount('tool_call')).toBe(1);
  });
});

describe('commands and shortcut', () => {
  it('on, off and a bare toggle', async () => {
    const h = await createHarness();
    await h.start();
    await h.command('on');

    expect(h.status()).toBe('⏸ plan');

    await h.command('off');

    expect(h.status()).toBeUndefined();

    await h.command('');

    expect(h.status()).toBe('⏸ plan');

    await h.command('');

    expect(h.status()).toBeUndefined();
    expect(h.messages()).toStrictEqual(['Plan mode on', 'Plan mode off', 'Plan mode on', 'Plan mode off']);
  });

  it('the shortcut toggles', async () => {
    const h = await createHarness();
    await h.start();
    await h.shortcuts[0]?.handler(h.ctx());

    expect(h.status()).toBe('⏸ plan');

    await h.shortcuts[0]?.handler(h.ctx());

    expect(h.status()).toBeUndefined();
  });

  it('status reports the mode', async () => {
    const h = await createHarness();
    await h.start();
    await h.command('status');
    await h.command('on');
    await h.command('status');

    expect(h.messages()).toStrictEqual(['Plan mode is off', 'Plan mode on', 'Plan mode is on']);
  });

  it('show prints the latest plan of the branch, or says there is none', async () => {
    const h = await createHarness({ selectAnswers: ['Cancel'] });
    await h.start();
    await h.command('show');

    expect(h.messages().at(-1)).toBe('No plan has been submitted on this branch.');

    await h.command('on');
    await h.submit();
    await h.command('show');

    expect(h.messages().at(-1)).toContain('# Plan: Add a flag');
    expect(h.messages().at(-1)).toContain('Decision: cancel');
  });

  it('warns about an unknown subcommand', async () => {
    const h = await createHarness();
    await h.start();
    await h.command('later');

    expect(h.ui.notifications.at(-1)).toStrictEqual({
      message: 'Usage: /readonly [on|off|status|show]',
      type: 'warning',
    });
  });
});

describe('input event', () => {
  it('turns plan mode on for /plan, notifies and continues', async () => {
    const h = await createHarness();
    await h.start();
    const result = await h.input('/plan add a thing');

    expect(result).toStrictEqual({ action: 'continue' });
    expect(h.status()).toBe('⏸ plan');
    expect(h.messages()).toStrictEqual(['Plan mode on']);
  });

  it('then lets the planner agent run and blocks implementer', async () => {
    const h = await createHarness();
    await h.start();
    await h.input('/plan x');

    await expect(h.call('Agent', { subagent_type: 'planner' })).resolves.toBeUndefined();
    await expect(verdict(h, 'Agent', { subagent_type: 'implementer' })).resolves.toBe('block');
  });

  it('ignores other input and does not notify twice', async () => {
    const h = await createHarness();
    await h.start();

    await expect(h.input('/review')).resolves.toStrictEqual({ action: 'continue' });
    await expect(h.input('plan this')).resolves.toStrictEqual({ action: 'continue' });
    await expect(h.input('/planning')).resolves.toStrictEqual({ action: 'continue' });
    expect(h.status()).toBeUndefined();

    await h.input('/plan');
    await h.input('/plan again');

    expect(h.messages()).toStrictEqual(['Plan mode on']);
  });

  it('honours autoOnTemplates', async () => {
    const h = await createHarness({ config: { autoOnTemplates: ['design'] } });
    await h.start();
    await h.input('/plan x');

    expect(h.status()).toBeUndefined();

    await h.input('/design x');

    expect(h.status()).toBe('⏸ plan');
  });
});

describe('before_agent_start', () => {
  it('appends the readonly block while on only', async () => {
    const h = await createHarness();
    await h.start();

    await expect(h.beforeStart()).resolves.toBeUndefined();

    await h.command('on');
    const started = await h.beforeStart();

    expect(started?.systemPrompt).toBe(`BASE\n\n${PROMPT}`);

    await h.command('off');

    await expect(h.beforeStart()).resolves.toBeUndefined();
  });
});

describe('status events', () => {
  it('answers a status request with the current state', async () => {
    const h = await createHarness();
    await h.start();
    h.statusEvents.length = 0;
    h.core.events.emit('readonly/status/request/v1', {});
    await h.command('on');
    h.statusEvents.length = 0;
    h.core.events.emit('readonly/status/request/v1', {});

    expect(h.statusEvents).toStrictEqual([{ active: true }]);
  });
});

describe('config warnings', () => {
  it('shows each warning once, on the first session_start', async () => {
    const h = await createHarness({ warnings: ['readonly: bad config; using defaults'] });
    await h.start();
    await h.start('resume');

    expect(h.ui.notifications).toStrictEqual([{ message: 'readonly: bad config; using defaults', type: 'warning' }]);
  });
});
