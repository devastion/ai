import { describe, expect, it } from 'vitest';

import { failing, messageOf, scripted, started } from './fake-pi.ts';

describe('runtime failures and skips', () => {
  it('warns once when bash changes cannot be detected without a Git snapshot', async () => {
    const h = await started();
    await h.prompt();
    await h.edit('bash');
    await h.settle();
    await h.prompt();
    await h.edit('bash');
    await h.settle();

    expect(h.notifications.filter((notice) => notice.message.includes('Git snapshot unavailable'))).toHaveLength(1);
    expect(h.calls).toStrictEqual([]);
  });

  it('preserves the snapshot warning after an aborted bash run', async () => {
    const h = await started();
    await h.prompt();
    await h.edit('bash');
    await h.settle(undefined, 'aborted');

    expect(h.notifications).toStrictEqual([]);

    await h.prompt();
    await h.edit('bash');
    await h.settle();

    expect(h.notifications.at(-1)?.message).toContain('Git snapshot unavailable');
  });

  it('retries missing binaries and shows skipped names until they become available', async () => {
    const h = await started({ bins: [] });

    await h.command('run');

    expect(h.status()).toBe('⚠ checks skipped');

    await h.command('');

    expect(h.notifications.at(-1)?.message).toContain('partial: 0 checks passed; skipped: typecheck, lint, test');

    await h.command('run');

    expect(h.notifications.filter((n) => n.message.includes('not found'))).toHaveLength(3);

    h.bins.add('/usr/bin/npm');

    await h.command('run');

    expect(h.status()).toBe('✓ checks');

    expect(h.ran()).toStrictEqual(['typecheck', 'lint', 'test']);
  });

  it('reports an execution exception as a failure and continues', async () => {
    const h = await started({
      respond: () => {
        throw new Error('spawn failed');
      },
    });

    await h.prompt();

    await h.edit();
    const reply = await h.settle();

    expect(messageOf(reply)).toContain('exit="error"');

    expect(messageOf(reply)).toContain('spawn failed');

    expect(h.status()).toBe('✗ checks');
  });

  it('preserves filtered output and reports an unavailable log when writing fails', async () => {
    const h = await started({ respond: scripted({ typecheck: failing('important error') }) });
    Object.assign(h.deps, { writeLog: () => Promise.reject(new Error('disk full')) });

    await h.prompt();

    await h.edit();
    const reply = await h.settle();

    expect(messageOf(reply)).toContain('important error');

    expect(messageOf(reply)).toContain('log write failed: Error: disk full');

    expect(h.status()).toBe('✗ checks');
  });
});
