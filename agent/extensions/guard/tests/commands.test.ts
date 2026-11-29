/* oxlint-disable typescript/prefer-readonly-parameter-types -- test callbacks and fixtures use plain mutable records */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { Harness } from './harness.ts';

describe('/guard command', () => {
  let h: Harness;
  beforeEach(async () => {
    h = await Harness.create();
    await h.start();
  });
  afterEach(async () => {
    await h.dispose();
  });

  it('answers /guard, /guard rules and /guard reload', async () => {
    await h.pi.command('guard', '', h.ctx);
    expect(h.lastNotification()).toContain('blocks this session: 0');
    await h.pi.command('guard', 'rules', h.ctx);
    expect(h.lastNotification()).toContain('pub.git-push  ask  default');
    await h.pi.command('guard', 'reload', h.ctx);
    expect(h.lastNotification()).toContain('guard: reloaded');
  });

  it('rejects an unknown subcommand', async () => {
    await h.pi.command('guard', 'off', h.ctx);
    expect(h.ui.notifications.at(-1)).toStrictEqual({
      message: 'guard: unknown subcommand "off"',
      type: 'error',
    });
  });

  it('shows decisions in /guard log without file contents or secret values', async () => {
    h.answerWith('Allow once');
    await h.call('bash', { command: 'GITHUB_TOKEN=abc123 git push origin x' });
    await h.call('write', { path: '/repo/.git/config', content: 'SECRET CONTENTS' });
    await h.pi.command('guard', 'log 5', h.ctx);
    const text = h.lastNotification();
    expect(text).toContain('ask-approved bash [pub.git-push]');
    expect(text).toContain('deny write [write.git-internals]');
    const everything = text + JSON.stringify(h.pi.entries);
    expect(everything).not.toContain('abc123');
    expect(everything).not.toContain('SECRET CONTENTS');
  });

  it('audits every ask and deny through appendEntry', async () => {
    h.answerWith('Deny');
    await h.call('read', { path: '.env' });
    await h.call('bash', { command: 'sudo ls' });
    expect(h.pi.entries.map((e) => e.type)).toStrictEqual(['guard:decision', 'guard:decision']);
    expect(h.pi.entries[1]?.data).toMatchObject({
      ruleId: 'priv.sudo',
      tool: 'bash',
      target: 'sudo ls',
      decision: 'ask-denied',
      source: 'default',
    });
  });
});

describe('/guard pause', () => {
  let h: Harness;
  beforeEach(async () => {
    h = await Harness.create();
    await h.start();
  });
  afterEach(async () => {
    await h.dispose();
  });

  it('pauses ask prompts after confirmation but keeps deny rules', async () => {
    h.answerWith('Pause');
    await h.pi.command('guard', 'pause 5', h.ctx);
    expect(h.ui.statuses.get('guard')).toBe('guard paused');
    h.ui.selectCalls.length = 0;
    await expect(h.call('bash', { command: 'rm -rf dist' })).resolves.toBeUndefined();
    expect(h.ui.selectCalls).toHaveLength(0);
    await expect(h.call('read', { path: '.env' })).resolves.toMatchObject({ block: true });
    await h.pi.command('guard', 'resume', h.ctx);
    expect(h.ui.statuses.get('guard')).toBe('guard ✗1');
  });

  it('does not pause when the confirmation is declined', async () => {
    h.answerWith('Cancel');
    await h.pi.command('guard', 'pause 5', h.ctx);
    expect(h.ui.statuses.get('guard')).toBe('guard');
  });

  it.each(['', '0', '121', 'abc'])('rejects the minutes "%s"', async (minutes) => {
    await h.pi.command('guard', `pause ${minutes}`, h.ctx);
    expect(h.ui.notifications.at(-1)?.type).toBe('error');
    expect(h.ui.selectCalls).toHaveLength(0);
  });

  it('needs a UI to pause', async () => {
    await h.start({ hasUI: false });
    await h.pi.command('guard', 'pause 5', h.ctx);
    expect(h.lastNotification()).toContain('needs a UI');
  });
});

describe('input re-check at tool_execution_start', () => {
  let h: Harness;
  beforeEach(async () => {
    h = await Harness.create();
    await h.start();
  });
  afterEach(async () => {
    await h.dispose();
  });

  async function startExecution(command: string): Promise<void> {
    const event = {
      type: 'tool_execution_start',
      toolCallId: 'x',
      toolName: 'bash',
      args: { command },
    };
    await h.pi.emit('tool_execution_start', event, h.ctx);
  }

  it('records when another extension changes the input after guard approved it', async () => {
    await h.call('bash', { command: 'ls' }, 'x');
    await startExecution('rm -rf /');
    expect(h.pi.entries.at(-1)?.type).toBe('guard:input-changed');
    expect(h.ui.notifications.at(-1)?.type).toBe('warning');
  });

  it('stays quiet when the input is unchanged', async () => {
    await h.call('bash', { command: 'ls' }, 'x');
    await startExecution('ls');
    expect(h.pi.entries).toStrictEqual([]);
  });
});
