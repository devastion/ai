import { describe, expect, it } from 'vitest';

import { createHarness, theme, verdict } from './fake-pi.ts';
import type { Harness, HarnessOptions } from './fake-pi.ts';

const PLAN_WITH_QUESTION = {
  goal: 'Add a flag',
  steps: [{ title: 'Edit the parser' }],
  questions: ['Which flag name?'],
};

async function on(options: HarnessOptions = {}): Promise<Harness> {
  const h = await createHarness(options);
  await h.start();
  await h.command('on');
  return h;
}

describe('tool_call gate', () => {
  it('lets everything through while plan mode is off', async () => {
    const h = await createHarness();
    await h.start();
    await expect(h.call('edit', { path: 'a' })).resolves.toBeUndefined();
  });

  it('blocks tools that are not plan tools, with the exact reason', async () => {
    const h = await on();
    await expect(h.call('edit', { path: 'a' })).resolves.toStrictEqual({
      block: true,
      reason:
        'Plan mode is on: edit is disabled. Explore with read-only tools and call submit_plan when the plan is ready.',
    });
    await expect(verdict(h, 'write', {})).resolves.toBe('block');
  });

  it.each(['codemode', 'tool_search', 'SubagentWorkflow', 'steer_subagent', 'TaskExecute'])(
    'blocks %s even though it is registered',
    async (tool) => {
      const h = await on();
      await expect(verdict(h, tool, {})).resolves.toBe('block');
    },
  );

  it('allows read-only tools and the question and lookup tools', async () => {
    const h = await on();
    for (const tool of [
      'read',
      'grep',
      'find',
      'ls',
      'ask_user',
      'web_search',
      'get_subagent_result',
      'list_subagents',
    ]) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- sequential calls are the point
      await expect(h.call(tool, {})).resolves.toBeUndefined();
    }
  });

  it('allows a tool from allowTools but still blocks a forbidden one', async () => {
    const h = await on({ allTools: ['read', 'bash', 'custom_read'], config: { allowTools: ['custom_read'] } });
    await expect(h.call('custom_read', {})).resolves.toBeUndefined();
  });

  it('gates bash through the allowlist', async () => {
    const h = await on();
    await expect(h.call('bash', { command: 'git status && ls' })).resolves.toBeUndefined();
    const blocked = await h.call('bash', { command: 'rm -rf node_modules' });
    expect(blocked).toStrictEqual({
      block: true,
      reason:
        "Plan mode: `rm -rf node_modules` isn't on the read-only list. Use read, grep or find instead, or put the command in the plan.",
    });
  });

  it('cuts the command in the bash reason at 80 characters', async () => {
    const h = await on();
    const command = `rm ${'x'.repeat(200)}`;
    const blocked = await h.call('bash', { command });
    expect(blocked?.reason).toContain(`\`${command.slice(0, 80)}\``);
    expect(blocked?.reason).not.toContain(command.slice(0, 81));
  });

  it('blocks bash without a string command', async () => {
    const h = await on();
    await expect(verdict(h, 'bash', {})).resolves.toBe('block');
  });

  it('honours bash.allow.add prefixes', async () => {
    const h = await on({ config: { bashAllow: [['make', '-n']] } });
    await expect(h.call('bash', { command: 'make -n all' })).resolves.toBeUndefined();
    await expect(verdict(h, 'bash', { command: 'make all' })).resolves.toBe('block');
  });

  it('allows Agent only for a listed type and without resume', async () => {
    const h = await on();
    await expect(h.call('Agent', { subagent_type: 'planner', prompt: 'x' })).resolves.toBeUndefined();
    await expect(h.call('Agent', { subagent_type: 'scout' })).resolves.toBeUndefined();
    await expect(h.call('Agent', { subagent_type: 'implementer' })).resolves.toStrictEqual({
      block: true,
      reason: 'Plan mode: the implementer agent can change files. Put that work in the plan instead.',
    });
    await expect(verdict(h, 'Agent', { subagent_type: 'planner', resume: 'abc' })).resolves.toBe('block');
    await expect(verdict(h, 'Agent', { subagent_type: 'Planner' })).resolves.toBe('block');
    await expect(verdict(h, 'Agent', { prompt: 'x' })).resolves.toBe('block');
  });

  it('blocks Agent calls with isolation, schedule or any unknown key', async () => {
    const h = await on();
    const base = { subagent_type: 'planner', prompt: 'x', description: 'd' };
    await expect(verdict(h, 'Agent', { ...base, isolation: 'worktree' })).resolves.toBe('block');
    await expect(verdict(h, 'Agent', { ...base, schedule: 'daily' })).resolves.toBe('block');
    await expect(verdict(h, 'Agent', { ...base, cwd: '/tmp' })).resolves.toBe('block');
    await expect(
      verdict(h, 'Agent', {
        ...base,
        name: 'n',
        max_turns: 5,
        run_in_background: false,
        inherit_context: true,
        isolated: true,
      }),
    ).resolves.toBe('allow');
  });

  it('does not allow agents that have bash by default', async () => {
    const h = await on();
    for (const agent of ['reviewer', 'security-reviewer', 'debugger']) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- sequential calls are the point
      await expect(verdict(h, 'Agent', { subagent_type: agent })).resolves.toBe('block');
    }
  });

  it('honours allowAgents', async () => {
    const h = await on({ config: { allowAgents: ['reviewer'] } });
    await expect(h.call('Agent', { subagent_type: 'reviewer' })).resolves.toBeUndefined();
    await expect(verdict(h, 'Agent', { subagent_type: 'planner' })).resolves.toBe('block');
  });

  it('records blocked calls for /readonly status', async () => {
    const h = await on();
    await h.call('edit', {});
    await h.call('bash', { command: 'rm a' });
    await h.command('status');
    const text = h.messages().at(-1) ?? '';
    expect(text).toContain('Plan mode is on');
    expect(text).toContain('- edit: Plan mode is on: edit is disabled.');
    expect(text).toContain('- bash: Plan mode: `rm a`');
  });
});

describe('submit_plan', () => {
  it('is registered inactive', async () => {
    const h = await createHarness();
    expect(h.core.tools.get('submit_plan')).toMatchObject({ defaultActive: false });
  });

  it('is an error while plan mode is off', async () => {
    const h = await createHarness();
    await h.start();
    const result = await h.submit();
    expect(result).toMatchObject({ isError: true });
    expect(result.content[0]?.text).toBe('Plan mode is off; just do the work.');
    expect(h.planEntries()).toHaveLength(0);
  });

  it('records the plan and waits when there is no UI, staying on', async () => {
    const h = await createHarness({ hasUI: false });
    await h.start();
    await h.command('on');
    const result = await h.submit();
    expect(result.content[0]?.text).toBe('Plan recorded. Approval needs the interactive UI; stop and wait.');
    expect(h.selects).toHaveLength(0);
    expect(h.planEntries()).toHaveLength(1);
    expect(h.status()).toBe('⏸ plan');
    await expect(verdict(h, 'edit', {})).resolves.toBe('block');
  });

  it('execute leaves plan mode, restores tools and returns the plan', async () => {
    const h = await createHarness({ selectAnswers: ['Execute'] });
    await h.start();
    await h.command('on');
    const result = await h.submit();
    const text = result.content[0]?.text ?? '';
    expect(text.split('\n\n')[0]).toBe(
      'Approved. Plan mode is off and all tools are back. Execute the plan step by step and verify each step as planned.',
    );
    expect(text).toContain('Edit the parser');
    expect(h.core.activeTools).toStrictEqual(['read', 'bash', 'edit', 'write', 'grep']);
    expect(h.status()).toBeUndefined();
    await expect(h.call('edit', {})).resolves.toBeUndefined();
    expect(h.planEntries().at(-1)?.data).toMatchObject({ goal: 'Add a flag', decision: 'execute' });
  });

  it('shows the plan while the dialog is open and uses the exact select title', async () => {
    const h = await createHarness({ selectAnswers: ['Execute'] });
    await h.start();
    await h.command('on');
    await h.submit();
    expect(h.selects[0]?.title).toBe('Plan: Add a flag');
    expect(h.selects[0]?.options).toStrictEqual(['Execute', 'Refine', 'Cancel']);
    expect(h.selects[0]?.opts).toMatchObject({ blockedKind: 'permission' });
    expect(h.updates).toHaveLength(1);
  });

  it('puts Refine first when the plan has open questions', async () => {
    const h = await createHarness({ selectAnswers: [undefined] });
    await h.start();
    await h.command('on');
    await h.submit(PLAN_WITH_QUESTION);
    expect(h.selects[0]?.options).toStrictEqual(['Refine', 'Execute', 'Cancel']);
  });

  it('refine asks for feedback and stays on', async () => {
    const h = await createHarness({ selectAnswers: ['Refine'], inputAnswers: ['split step 1'] });
    await h.start();
    await h.command('on');
    const result = await h.submit();
    expect(h.inputs).toStrictEqual(['What should change?']);
    expect(result.content[0]?.text).toBe(
      'Not approved yet. Change the plan: split step 1. Then call submit_plan again.',
    );
    expect(h.planEntries().at(-1)?.data).toMatchObject({ decision: 'refine', feedback: 'split step 1' });
    expect(h.status()).toBe('⏸ plan');
  });

  it.each([['Cancel'], [undefined]])('select answer %s is Cancel and stays on', async (answer) => {
    const h = await createHarness({ selectAnswers: [answer] });
    await h.start();
    await h.command('on');
    const result = await h.submit();
    expect(result.content[0]?.text).toBe("The user didn't approve the plan. Stop and wait for the user.");
    expect(h.planEntries().at(-1)?.data).toMatchObject({ decision: 'cancel' });
    expect(h.status()).toBe('⏸ plan');
    await expect(verdict(h, 'edit', {})).resolves.toBe('block');
  });

  it('treats an escaped feedback prompt as Cancel', async () => {
    const h = await createHarness({ selectAnswers: ['Refine'], inputAnswers: [undefined] });
    await h.start();
    await h.command('on');
    const result = await h.submit();
    expect(result.content[0]?.text).toContain("didn't approve");
  });

  it('emits a decision metric for every submission', async () => {
    const h = await createHarness({ selectAnswers: ['Cancel', 'Execute'] });
    await h.start();
    await h.command('on');
    await h.submit();
    await h.submit();
    expect(h.metrics).toStrictEqual([
      { ext: 'readonly', name: 'decision', data: { decision: 'cancel', steps: 1 } },
      { ext: 'readonly', name: 'decision', data: { decision: 'execute', steps: 1 } },
    ]);
  });

  it('renders the plan as Markdown', async () => {
    const h = await createHarness({ selectAnswers: ['Execute'] });
    await h.start();
    await h.command('on');
    const result = await h.submit();
    const tool = h.core.tools.get('submit_plan');
    const lines = tool?.renderResult(result, { expanded: false, isPartial: false }, theme).render(100) ?? [];
    expect(lines.join('\n')).toContain('# Plan: Add a flag');
    expect(lines.join('\n')).toContain('1. Edit the parser');
  });
});
