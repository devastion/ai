import { setTimeout as sleep } from 'node:timers/promises';

import { METRICS_EVENT } from '@devastion/pi-lib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { Harness } from './harness.ts';

describe('guard tool_call wiring', () => {
  let h: Harness;

  beforeEach(async () => {
    h = await Harness.create();
  });

  afterEach(async () => {
    await h.dispose();
  });

  it('allows a harmless call without a prompt and sets the status', async () => {
    await h.start();

    await expect(h.call('bash', { command: 'ls -la' })).resolves.toBeUndefined();
    expect(h.ui.selectCalls).toHaveLength(0);
    expect(h.ui.statuses.get('guard')).toBe('guard');
  });

  it('blocks a deny with the exact §8 format and counts it', async () => {
    await h.start();
    const result = await h.call('read', { path: '.env' });

    expect(result).toStrictEqual({
      block: true,
      reason:
        'Blocked by guard [secret.dotenv]: Dotenv files hold secrets. Target: .env. Do not retry this with an equivalent command or a different tool. Tell the user what you need and why, and let them run it or approve it.',
    });
    expect(h.ui.statuses.get('guard')).toBe('guard ✗1');
  });

  it('denies an ask without UI and ends the reason with the suffix', async () => {
    await h.start({ hasUI: false });
    const result = await h.call('bash', { command: 'rm -rf dist' });

    expect(result).toMatchObject({ block: true });
    expect(result?.reason).toMatch(/^Blocked by guard \[fs\.rm-recursive-force\]:.*\(no UI to confirm\)$/u);
    expect(h.ui.selectCalls).toHaveLength(0);
  });

  it('shows the confirmation with three options, timeout and no signal outside a run', async () => {
    await h.start();
    h.answerWith('Allow once');

    await expect(h.call('bash', { command: 'rm -rf dist' })).resolves.toBeUndefined();

    const [shown] = h.ui.selectCalls;

    expect(shown?.title).toBe('Guard: Recursive forced deletion\nrm -rf dist');
    expect(shown?.options).toStrictEqual(['Allow once', 'Allow for this session', 'Deny']);
    expect(shown?.opts).toStrictEqual({ timeout: 300_000 });
  });

  it('truncates the shown target to 500 characters', async () => {
    await h.start();
    h.answerWith('Allow once');
    await h.call('bash', { command: `rm -rf ${'x'.repeat(800)}` });
    const [, target] = h.ui.selectCalls[0]!.title.split('\n');

    expect(target).toHaveLength(500);
  });

  it.each([undefined, 'Deny'])('treats the answer %s as deny', async (answer) => {
    await h.start();
    h.answerWith(answer);
    const result = await h.call('bash', { command: 'rm -rf dist' });

    expect(result).toMatchObject({ block: true });
    expect(result?.reason).toContain('(denied or no answer)');
  });

  it('denies a call it cannot inspect', async () => {
    await h.start();
    const result = await h.call('write', { path: '/repo/\u0000bad', content: '' });

    expect(result).toMatchObject({ block: true });
    expect(result?.reason).toContain('guard.internal-error');
  });
});

describe('guard session approvals and queueing', () => {
  let h: Harness;

  beforeEach(async () => {
    h = await Harness.create();
    await h.start();
  });

  afterEach(async () => {
    await h.dispose();
  });

  it('remembers "Allow for this session" for an identical call only', async () => {
    h.answerWith('Allow for this session');

    await expect(h.call('bash', { command: 'rm -rf dist' })).resolves.toBeUndefined();
    await expect(h.call('bash', { command: 'rm -rf dist' }, 'call-2')).resolves.toBeUndefined();
    expect(h.ui.selectCalls).toHaveLength(1);

    await h.call('bash', { command: 'rm -rf dis' });
    await h.call('bash', { command: 'rm -rf dist ' });

    expect(h.ui.selectCalls).toHaveLength(3);
  });

  it('keys the approval by tool as well as target', async () => {
    h.answerWith('Allow for this session');
    await h.call('write', { path: '/etc/hosts', content: '' });
    await h.call('edit', { path: '/etc/hosts', edits: [] });

    expect(h.ui.selectCalls).toHaveLength(2);
  });

  it('clears session approvals on session_start', async () => {
    h.answerWith('Allow for this session');
    await h.call('bash', { command: 'rm -rf dist' });
    await h.pi.emit('session_start', { type: 'session_start', reason: 'reload' }, h.ctx);
    await h.call('bash', { command: 'rm -rf dist' });

    expect(h.ui.selectCalls).toHaveLength(2);
  });

  it('shows parallel dialogs one at a time', async () => {
    let open = 0;
    let maxOpen = 0;
    h.ui.answer = async () => {
      open += 1;
      maxOpen = Math.max(maxOpen, open);
      await sleep(5);
      open -= 1;
      return 'Allow once';
    };
    await Promise.all([
      h.call('bash', { command: 'rm -rf a' }, 'a'),
      h.call('bash', { command: 'rm -rf b' }, 'b'),
      h.call('bash', { command: 'git push origin x' }, 'c'),
    ]);

    expect(h.ui.selectCalls).toHaveLength(3);
    expect(maxOpen).toBe(1);
  });

  it('does not prompt twice for identical parallel calls once one is approved for the session', async () => {
    h.ui.answer = async () => {
      await sleep(5);
      return 'Allow for this session';
    };
    await Promise.all([h.call('bash', { command: 'rm -rf a' }, 'a'), h.call('bash', { command: 'rm -rf a' }, 'b')]);

    expect(h.ui.selectCalls).toHaveLength(1);
  });
});

describe('guard metrics event', () => {
  it('emits the rule id and decision, nothing else', async () => {
    const h = await Harness.create();
    try {
      await h.start();
      const seen: unknown[] = [];
      h.pi.api.events.on(METRICS_EVENT, (data) => {
        seen.push(data);
      });
      await h.call('read', { path: '.env' });

      expect(seen).toStrictEqual([
        { ext: 'guard', name: 'decision', data: { ruleId: 'secret.dotenv', decision: 'deny' } },
      ]);
    } finally {
      await h.dispose();
    }
  });
});
