import { describe, expect, it } from 'vitest';

import { clickTarget, desktopCommand, desktopEnabled, isMissingBinary } from '../src/channels/desktop.ts';

describe('desktopCommand', () => {
  it('passes macOS title and body as separate arguments', () => {
    const command = desktopCommand('darwin', 'a"b', '$(x)');

    expect(command?.command).toBe('osascript');
    expect(command?.args.slice(-2)).toStrictEqual(['a"b', '$(x)']);

    const script = command?.args.slice(0, -2).join('\n');

    expect(script).not.toContain('a"b');
    expect(script).not.toContain('$(x)');
  });

  it('builds the Linux command', () => {
    expect(desktopCommand('linux', 'pi · x', 'Done')).toStrictEqual({
      command: 'notify-send',
      args: ['--app-name=pi', '--', 'pi · x', 'Done'],
    });
  });

  it('has no command elsewhere', () => {
    expect(desktopCommand('win32', 't', 'b')).toBeUndefined();
  });

  it('removes control characters from the arguments', () => {
    expect(desktopCommand('linux', 't\u001B', 'a\u0007b')?.args.slice(-2)).toStrictEqual(['t', 'ab']);
  });
});

describe('desktopEnabled', () => {
  it.each([
    ['auto', {}, true],
    ['auto', { SSH_CONNECTION: '1 2 3 4' }, false],
    ['auto', { SSH_TTY: '/dev/pts/1' }, false],
    ['on', { SSH_CONNECTION: '1 2 3 4' }, true],
    ['off', {}, false],
  ] as const)('%s with %j is %s', (setting, env, expected) => {
    expect(desktopEnabled(setting, env)).toStrictEqual(expected);
  });
});

describe('isMissingBinary', () => {
  it('reads the spawn error that pi.exec reports', () => {
    const replies = [
      { code: 1, stderr: 'spawn notify-send ENOENT' },
      { code: 1, stderr: 'boom' },
      { code: 0, stderr: '' },
    ] as const;
    const results = replies.map((result) => isMissingBinary(result));

    expect(results).toStrictEqual([true, false, false]);
  });
});

describe('clickTarget', () => {
  it('names the app from TERM_PROGRAM', () => {
    expect(clickTarget({ TERM_PROGRAM: 'ghostty' })).toStrictEqual({ bundleId: 'com.mitchellh.ghostty' });
  });

  it('has no target for an unknown terminal', () => {
    expect(clickTarget({ TERM_PROGRAM: 'xterm' })).toBeUndefined();
    expect(clickTarget({})).toBeUndefined();
  });

  it('selects the tmux pane and quotes the socket', () => {
    const target = clickTarget({
      TERM_PROGRAM: 'ghostty',
      TMUX: "/tmp/it's/default,1,0",
      TMUX_PANE: '%3',
      PATH: '/bin',
    });

    expect(target?.execute).toContain(String.raw`tmux -S '/tmp/it'\''s/default' select-window -t %3`);
    expect(target?.execute).toContain('select-pane -t %3');
  });

  it('ignores a TMUX_PANE that is not %digits', () => {
    const target = clickTarget({ TERM_PROGRAM: 'ghostty', TMUX: '/s,1,0', TMUX_PANE: '%1; rm -rf ~' });

    expect(target?.execute).toBeUndefined();
  });
});

describe('desktopCommand with a click target', () => {
  it('uses terminal-notifier on macOS', () => {
    const command = desktopCommand('darwin', 'pi · x', 'Done', { bundleId: 'com.mitchellh.ghostty' });

    expect(command).toStrictEqual({
      command: 'terminal-notifier',
      args: ['-title', 'pi · x', '-message', 'Done', '-group', 'pi', '-activate', 'com.mitchellh.ghostty'],
    });
  });
});
