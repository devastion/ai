import { interactiveCommand, SSH_STATUS_EVENT } from '@devastion/pi-lib';
import { createFakePiCore } from '@devastion/pi-lib/testing';
import { describe, expect, it, vi } from 'vitest';

import interactiveShell from '../src/index.ts';

describe('interactive shell', () => {
  it('detects commands, pipelines, forced commands and exclusions', () => {
    expect(interactiveCommand('vim x', {})).toBe('vim x');
    expect(interactiveCommand('cat x | less', {})).toBe('cat x | less');
    expect(interactiveCommand('i echo hi', {})).toBe('echo hi');
    expect(interactiveCommand('vim x', { INTERACTIVE_EXCLUDE: 'vim' })).toBeUndefined();
    expect(interactiveCommand('foo x', { INTERACTIVE_COMMANDS: 'foo' })).toBe('foo x');
    expect(interactiveCommand('echo hi', {})).toBeUndefined();
  });

  it('blocks remote and non-TUI commands and passes ordinary commands', async () => {
    const pi = createFakePiCore();
    interactiveShell(pi.api);
    const ctx = { hasUI: false, mode: 'print' };

    await expect(pi.emit('user_bash', { command: 'echo hi', cwd: '/' }, ctx)).resolves.toBeUndefined();
    await expect(pi.emit('user_bash', { command: 'vim', cwd: '/' }, ctx)).resolves.toMatchObject({
      result: { exitCode: 1, output: 'Interactive commands require a TUI.' },
    });

    pi.events.emit(SSH_STATUS_EVENT, { active: { path: '/remote' } });

    await expect(pi.emit('user_bash', { command: 'i echo hi', cwd: '/' }, ctx)).resolves.toMatchObject({
      result: { exitCode: 1, output: 'Interactive commands are unavailable while SSH is connected. Disconnect first.' },
    });
  });

  it('restores the TUI and reports a shell failure', async () => {
    const pi = createFakePiCore();
    interactiveShell(pi.api);
    const stop = vi.fn<() => void>();
    const start = vi.fn<() => void>();
    const requestRender = vi.fn<(force: boolean) => void>();
    const ctx = {
      hasUI: true,
      mode: 'tui',
      ui: {
        custom: (factory: (tui: unknown, theme: unknown, keys: unknown, done: (value: unknown) => void) => unknown) => {
          let value: unknown;
          factory({ stop, start, requestRender }, {}, {}, (result) => {
            value = result;
          });
          return Promise.resolve(value);
        },
      },
    };
    const write = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    try {
      const result = await pi.emit('user_bash', { command: 'i exit 7', cwd: process.cwd() }, ctx);

      expect(result).toMatchObject({ result: { exitCode: 7 } });
      // oxlint-disable-next-line vitest/prefer-called-once -- conflicts with prefer-called-times
      expect(stop).toHaveBeenCalledTimes(1);
      // oxlint-disable-next-line vitest/prefer-called-once -- conflicts with prefer-called-times
      expect(start).toHaveBeenCalledTimes(1);
      expect(requestRender).toHaveBeenCalledWith(true);

      const cwdResult = await pi.emit('user_bash', { command: 'i test "$PWD" = /', cwd: '/' }, ctx);

      expect(cwdResult).toMatchObject({ result: { exitCode: 0 } });

      const spawnError = await pi.emit(
        'user_bash',
        { command: 'i echo hello', cwd: '/nonexistent-pi-interactive-test-path' },
        ctx,
      );

      expect(spawnError).toMatchObject({ result: { exitCode: 1 } });
    } finally {
      write.mockRestore();
    }
  });
});
