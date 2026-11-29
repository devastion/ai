import { stripControl } from '../format.ts';
import type { DesktopSetting, Env } from '../types.ts';

export const DESKTOP_TIMEOUT_MS = 3000;

export type Command = { readonly command: string; readonly args: readonly string[] };

/** `auto` is off over SSH: the notification would appear on the remote machine. */
export function desktopEnabled(setting: DesktopSetting, env: Env): boolean {
  if (setting !== 'auto') {
    return setting === 'on';
  }
  return env['SSH_CONNECTION'] === undefined && env['SSH_TTY'] === undefined;
}

/**
 * Title and body are separate argv entries and never part of a script string, and no shell runs.
 * Every title starts with `pi` and every body with a fixed word, so neither can read as an option.
 * `notify-send` also gets `--`.
 */
export function desktopCommand(platform: string, title: string, body: string): Command | undefined {
  const safeTitle = stripControl(title);
  const safeBody = stripControl(body);
  if (platform === 'darwin') {
    return {
      command: 'osascript',
      args: [
        '-e',
        'on run argv',
        '-e',
        'display notification (item 2 of argv) with title (item 1 of argv)',
        '-e',
        'end run',
        safeTitle,
        safeBody,
      ],
    };
  }
  if (platform === 'linux') {
    return { command: 'notify-send', args: ['--app-name=pi', '--', safeTitle, safeBody] };
  }
  return undefined;
}

/**
 * `pi.exec` never rejects for a missing binary: pi 1.7.0 turns the spawn error into
 * `{ code: 1, stderr: 'spawn <cmd> ENOENT' }`.
 */
export function isMissingBinary(result: {
  readonly code: number;
  readonly stderr: string;
}): boolean {
  return result.code !== 0 && result.stderr.includes('ENOENT');
}
