import { describe, expect, it } from 'vitest';

import { failing, scripted, started } from './fake-pi.ts';

describe('/verify-gate command', () => {
  it('shows the state, the commands and their source', async () => {
    const h = await started();
    await h.command('');
    const text = h.notifications.at(-1)?.message ?? '';

    expect(text).toContain('verify-gate: on');
    expect(text).toContain('commands (auto-detected):');
    expect(text).toContain('typecheck: npm run -s typecheck');
    expect(text).toContain('maxRounds: 2');
    expect(text).toContain('last result: no run yet');
  });

  it('runs the checks without changes, displays the result and never continues', async () => {
    const h = await started({ respond: scripted({ lint: failing('lint error\n') }) });
    await h.command('run');

    expect(h.ran()).toStrictEqual(['typecheck', 'lint']);

    const text = h.notifications.at(-1)?.message ?? '';

    expect(text).toContain('lint failed (exit 1)');
    expect(text).toContain('lint error');
    expect(h.status()).toBe('✗ checks');

    const reply = await h.settle();

    expect(reply).toBeUndefined();
  });

  it('reports a pass of /verify-gate run', async () => {
    const h = await started();
    await h.command('run');

    expect(h.notifications.at(-1)?.message).toBe('verify-gate: ✓ 3 checks passed');
  });

  it('turns the gate off and on for the session', async () => {
    const h = await started();
    await h.command('off');

    expect(h.status()).toBe('checks off');

    await h.prompt();
    await h.edit();
    await h.settle();

    expect(h.calls).toStrictEqual([]);

    await h.command('on');

    expect(h.status()).toBeUndefined();

    await h.command('run');

    expect(h.calls).toHaveLength(3);
  });

  it('shows usage for an unknown argument', async () => {
    const h = await started();
    await h.command('bogus');

    expect(h.notifications.at(-1)?.message).toBe('usage: /verify-gate [run|on|off]');
  });
});
