import { METRICS_EVENT, SSH_STATUS_EVENT } from '@devastion/pi-lib';
import { describe, expect, it } from 'vitest';

import { failing, flush, hangUntilAbort, messageOf, PACKAGE_JSON, result, scripted, started } from './fake-pi.ts';

describe('verify-gate behaviour', () => {
  it('runs the checks once after an edit and shows ✓', async () => {
    const h = await started();
    await h.prompt();
    await h.edit();
    const reply = await h.settle();
    expect(reply).toBeUndefined();
    expect(h.ran()).toStrictEqual(['typecheck', 'lint', 'test']);
    expect(h.calls[0]?.command).toBe('/usr/bin/npm');
    expect(h.calls[0]?.args).toStrictEqual(['run', '-s', 'typecheck']);
    expect(h.status()).toBe('✓ checks');
  });

  it('does nothing for a read-only run', async () => {
    const h = await started();
    await h.prompt();
    await h.edit('read');
    await h.edit('edit', true);
    await expect(h.settle()).resolves.toBeUndefined();
    expect(h.calls).toStrictEqual([]);
  });

  it('runs the checks when a bash command changed files, seen through the git fingerprint', async () => {
    const h = await started();
    h.git.status = ' M a.ts\0';
    h.stats.set('/repo/a.ts', { size: 1, mtimeMs: 1 });
    await h.prompt();
    h.stats.set('/repo/a.ts', { size: 2, mtimeMs: 2 });
    await h.settle();
    expect(h.ran()).toStrictEqual(['typecheck', 'lint', 'test']);
  });

  it('does not run when the fingerprint is unchanged', async () => {
    const h = await started();
    h.git.status = ' M a.ts\0';
    await h.prompt();
    await h.settle();
    expect(h.calls).toStrictEqual([]);
  });

  it('stops at the first failing check and continues with one message', async () => {
    const h = await started({ respond: scripted({ typecheck: failing('a.ts:1:1 error TS1\n', 2) }) });
    await h.prompt();
    await h.edit();
    const reply = await h.settle();
    expect(h.ran()).toStrictEqual(['typecheck']);
    expect(reply).toMatchObject({ continue: true });
    expect(reply?.entries).toHaveLength(1);
    const entry = reply?.entries?.[0];
    expect(entry).toMatchObject({ type: 'custom_message', customType: 'verify-gate', display: true });
    const text = messageOf(reply);
    expect(text).toContain('<verify-gate round="1/2">');
    expect(text).toContain('exit="2"');
    expect(text).toContain('a.ts:1:1 error TS1');
    expect(h.logs.get('/tmp/pi-verify-gate/sess-0-typecheck.log')).toBe('a.ts:1:1 error TS1\n');
    expect(h.notifications).toStrictEqual([]);
  });

  it('keeps the entries that pi already collected', async () => {
    const h = await started({ respond: scripted({ typecheck: failing('x') }) });
    await h.prompt();
    await h.edit();
    const reply = (await h.core.emit(
      'agent_before_settle',
      { type: 'agent_before_settle', entries: [{ type: 'custom', customType: 'other' }], outcome: 'completed' },
      h.ctx(),
    )) as { entries: unknown[] };
    expect(reply.entries).toHaveLength(2);
  });

  it('gives up after maxRounds with ✗ and a display-only notice', async () => {
    const h = await started({ respond: scripted({ typecheck: failing('boom') }) });
    await h.prompt();
    await h.edit();
    const first = await h.settle();
    expect(first).toMatchObject({ continue: true });
    await h.edit();
    const second = await h.settle();
    expect(messageOf(second)).toContain('round="2/2"');
    await h.edit();
    const last = await h.settle();
    expect(last).toBeUndefined();
    expect(h.status()).toBe('✗ checks');
    expect(h.notifications).toStrictEqual([
      {
        message:
          'verify-gate: checks still failing after 2 rounds (typecheck). Last output: /tmp/pi-verify-gate/sess-2-typecheck.log',
        type: 'warning',
      },
    ]);
  });

  it('does not continue after an edit-free continuation, because nothing changed', async () => {
    const h = await started({ respond: scripted({ typecheck: failing('boom') }) });
    await h.prompt();
    await h.edit();
    await h.settle();
    await expect(h.settle()).resolves.toBeUndefined();
    expect(h.ran()).toStrictEqual(['typecheck']);
  });

  it('shows ✓ after one failure and resets the round on the next user prompt', async () => {
    let failNext = true;
    const h = await started({
      respond: (call) => {
        const name = call.args.at(-1);
        if (name === 'typecheck' && failNext) {
          return failing('bad');
        }
        return result('');
      },
    });
    await h.prompt();
    await h.edit();
    const first = await h.settle();
    expect(first).toMatchObject({ continue: true });
    failNext = false;
    await h.edit();
    await h.settle();
    expect(h.status()).toBe('✓ checks');
    failNext = true;
    await h.prompt();
    await h.edit();
    const again = await h.settle();
    expect(messageOf(again)).toContain('round="1/2"');
  });

  it('kills the checks on abort and settles without a result or a message', async () => {
    const h = await started({
      respond: hangUntilAbort,
    });
    await h.prompt();
    await h.edit();
    const controller = new AbortController();
    const pending = h.settle(controller.signal);
    await flush();
    expect(h.status()).toBe('… checks');
    controller.abort();
    await expect(pending).resolves.toBeUndefined();
    expect(h.ran()).toStrictEqual(['typecheck']);
    expect(h.status()).toBeUndefined();
    expect(h.notifications).toStrictEqual([]);
  });

  it('skips the gate when the run was aborted', async () => {
    const h = await started();
    await h.prompt();
    await h.edit();
    await expect(h.settle(undefined, 'aborted')).resolves.toBeUndefined();
    expect(h.calls).toStrictEqual([]);
  });

  it('reports a timeout as a timeout and passes the per-command timeout in ms', async () => {
    const h = await started({
      files: { '/repo/package.json': PACKAGE_JSON },
      respond: () => ({ stdout: '', stderr: 'slow', code: 1, killed: true, truncated: false }),
    });
    await h.prompt();
    await h.edit();
    const reply = await h.settle();
    expect(messageOf(reply)).toContain('exit="timeout"');
    expect(h.calls[0]?.options?.timeout).toBe(300_000);
  });

  it('notifies once about a missing binary, skips that check and runs the rest', async () => {
    const files = {
      '/repo/pyrightconfig.json': '{}',
      '/repo/ruff.toml': '',
      '/repo/.venv/bin/pyright': '',
      '/repo/.venv/bin/ruff': '',
    };
    const h = await started({ files, bins: ['/repo/.venv/bin/ruff'] });
    await h.prompt();
    await h.edit();
    await h.settle();
    await h.prompt();
    await h.edit();
    await h.settle();
    expect(h.notifications).toStrictEqual([
      { message: 'verify-gate: .venv/bin/pyright not found; skipping pyright', type: 'info' },
    ]);
    expect(h.calls.map((c) => c.command)).toStrictEqual(['/repo/.venv/bin/ruff', '/repo/.venv/bin/ruff']);
    expect(h.calls[0]?.args).toStrictEqual(['check', '--no-fix']);
    expect(h.status()).toBe('✓ checks');
  });

  it('does nothing while an ssh session is active', async () => {
    const h = await started();
    h.core.events.emit(SSH_STATUS_EVENT, { active: { path: '/srv' } });
    expect(h.status()).toBe('checks off (ssh)');
    await h.prompt();
    await h.edit();
    await expect(h.settle()).resolves.toBeUndefined();
    expect(h.calls).toStrictEqual([]);
    // oxlint-disable-next-line unicorn/no-null -- `null` is the wire value for "not connected"
    h.core.events.emit(SSH_STATUS_EVENT, { active: null });
    expect(h.status()).toBeUndefined();
  });

  it('notifies once when no checks are found', async () => {
    const h = await started({ empty: true });
    await h.prompt();
    await h.edit();
    await h.settle();
    await h.edit();
    await h.settle();
    expect(h.notifications).toStrictEqual([
      { message: 'verify-gate: no checks found; configure commands in verify-gate.json', type: 'info' },
    ]);
  });

  it('clears the status on session_start', async () => {
    const h = await started();
    await h.prompt();
    await h.edit();
    await h.settle();
    await h.start();
    expect(h.status()).toBeUndefined();
  });
});

describe('verify-gate metrics event', () => {
  it('emits the result of a gate run', async () => {
    const h = await started({ respond: scripted({ typecheck: failing('a.ts:1:1 error TS1\n', 2) }) });
    const seen: unknown[] = [];
    h.core.api.events.on(METRICS_EVENT, (data) => {
      seen.push(data);
    });
    await h.prompt();
    await h.edit();
    await h.settle();
    expect(seen).toStrictEqual([
      { ext: 'verify-gate', name: 'result', data: { passed: false, round: 0, check: 'typecheck' } },
    ]);
  });
});
