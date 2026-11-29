import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { GUARD_SUPPORT_EVENT, GUARD_SUPPORT_REQUEST_EVENT, parseGuardSupport } from '@devastion/pi-lib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import guard from '../src/index.ts';
import { classifyTool } from '../src/tools.ts';
import { createFakePi } from './fake-pi.ts';
import { Harness } from './harness.ts';

describe('guard and the process tool', () => {
  let h: Harness;
  beforeEach(async () => {
    h = await Harness.create();
    await h.start({ hasUI: false });
  });
  afterEach(async () => {
    await h.dispose();
  });

  it('gives process start the verdict bash gives the same command', async () => {
    const viaBash = await h.call('bash', { command: 'rm -rf /' });
    const viaProcess = await h.call('process', { action: 'start', name: 'x', command: 'rm -rf /' });
    expect(viaBash).toMatchObject({ block: true });
    expect(viaProcess).toMatchObject({ block: true });
    expect(viaProcess?.reason).toContain('fs.');
    expect(viaProcess?.reason).toContain('Target: rm -rf /');
  });

  it('checks the new command of a restart and the stored one is not rechecked', async () => {
    const withCommand = await h.call('process', { action: 'restart', name: 'x', command: 'rm -rf /' });
    expect(withCommand).toMatchObject({ block: true });
    await expect(h.call('process', { action: 'restart', name: 'x' })).resolves.toBeUndefined();
  });

  it('allows logs, list and stop', async () => {
    for (const input of [
      { action: 'logs', name: 'x', filter: 'rm -rf /' },
      { action: 'list' },
      { action: 'stop', name: 'x' },
    ]) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- one call at a time keeps the audit log ordered
      await expect(h.call('process', input)).resolves.toBeUndefined();
    }
  });

  it('blocks send of a denied command and allows a harmless line', async () => {
    const denied = await h.call('process', { action: 'send', name: 'x', input: 'rm -rf /' });
    expect(denied).toMatchObject({ block: true });
    await expect(h.call('process', { action: 'send', name: 'x', input: 'rs' })).resolves.toBeUndefined();
  });

  it('ignores a toolKinds override for process', async () => {
    await writeFile(join(h.agentDir, 'guard.json'), JSON.stringify({ toolKinds: { process: 'read-path' } }));
    await h.start({ hasUI: false });
    const result = await h.call('process', { action: 'start', name: 'x', command: 'rm -rf /' });
    expect(result).toMatchObject({ block: true });
    expect(classifyTool('process', { process: 'read-path' }, { action: 'list' })).toBe('other');
  });

  it('fires secret rules for a start with its own cwd', async () => {
    const result = await h.call('process', {
      action: 'start',
      name: 'x',
      command: 'cat .env',
      cwd: '/repo/app',
    });
    expect(result?.reason).toContain('secret.');
  });
});

describe('guard support handshake', () => {
  it('answers a request right after load, before any session_start', () => {
    const pi = createFakePi();
    guard(pi.api);
    const answers: unknown[] = [];
    pi.events.on(GUARD_SUPPORT_EVENT, (payload) => {
      answers.push(payload);
    });
    pi.events.emit(GUARD_SUPPORT_REQUEST_EVENT, {});
    expect(answers.map((payload) => parseGuardSupport(payload))).toStrictEqual([{ shellTools: ['process'] }]);
  });

  it('answers whichever extension loaded first', () => {
    const pi = createFakePi();
    const answers: unknown[] = [];
    pi.events.on(GUARD_SUPPORT_EVENT, (payload) => {
      answers.push(payload);
    });
    pi.events.emit(GUARD_SUPPORT_REQUEST_EVENT, {});
    expect(answers).toHaveLength(0);
    guard(pi.api);
    pi.events.emit(GUARD_SUPPORT_REQUEST_EVENT, {});
    expect(answers).toHaveLength(1);
  });
});
