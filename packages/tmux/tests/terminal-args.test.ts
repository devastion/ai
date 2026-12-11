import { describe, expect, it } from 'vite-plus/test';
import {
  attachCommand,
  captureArgs,
  isSlug,
  newSessionArgs,
  sendKeysArgs,
  sendTextArgs,
  socketName,
} from '../src/terminal/args.ts';

describe('terminal args', () => {
  it('names a private socket per agent process', () => {
    expect(socketName('my agent', 42)).toBe('my_agent-terminal-42');
  });

  it('accepts slugs tmux keeps as they are', () => {
    expect(isSlug('python-repl_2')).toBe(true);
    expect(isSlug('a.b')).toBe(false);
    expect(isSlug('a:b')).toBe(false);
    expect(isSlug('')).toBe(false);
  });

  it('starts a detached session on the private server without the user config, keeping the pane after exit', () => {
    expect(
      newSessionArgs('s', {
        name: 'py-1',
        cwd: '/w',
        width: 200,
        height: 50,
        command: 'python3',
      }),
    ).toEqual([
      '-u',
      '-L',
      's',
      '-f',
      '/dev/null',
      'new-session',
      '-d',
      '-P',
      '-F',
      '#{socket_path}',
      '-s',
      'py-1',
      '-x',
      '200',
      '-y',
      '50',
      '-c',
      '/w',
      '-e',
      'PYTHON_BASIC_REPL=1',
      'python3',
      ';',
      'set-window-option',
      '-t',
      '=py-1:',
      'remain-on-exit',
      'on',
    ]);
  });

  it('omits the program to start a shell', () => {
    const args = newSessionArgs('s', {
      name: 'sh-1',
      cwd: '/w',
      width: 80,
      height: 24,
      command: undefined,
    });
    expect(args[args.indexOf(';') - 1]).toBe('PYTHON_BASIC_REPL=1');
  });

  it('sends text literally and keys by name, to the exact session', () => {
    expect(sendTextArgs('s', 'py-1', '-x')).toEqual([
      '-u',
      '-L',
      's',
      '-f',
      '/dev/null',
      'send-keys',
      '-t',
      '=py-1:',
      '-l',
      '--',
      '-x',
    ]);
    expect(sendKeysArgs('s', 'py-1', ['C-c', 'Enter']).slice(5)).toEqual([
      'send-keys',
      '-t',
      '=py-1:',
      'C-c',
      'Enter',
    ]);
  });

  it('captures joined lines with scrollback', () => {
    expect(captureArgs('s', 'py-1', 200).slice(5)).toEqual([
      'capture-pane',
      '-p',
      '-J',
      '-t',
      '=py-1:',
      '-S',
      '-200',
    ]);
  });

  it('gives a shell-quoted attach command', () => {
    expect(attachCommand('s', 'py-1')).toBe('tmux -L s attach -t =py-1:');
    expect(attachCommand("a b'c", 'py-1')).toBe(
      String.raw`tmux -L 'a b'\''c' attach -t =py-1:`,
    );
  });
});
