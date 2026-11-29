import { stripControl } from '../format.ts';
import type { DesktopSetting, Env } from '../types.ts';

export const DESKTOP_TIMEOUT_MS = 3000;

export type Command = { readonly command: string; readonly args: readonly string[] };

/** What a click on a macOS notification does: bring the terminal app forward, then the tmux pane. */
export type ClickTarget = { readonly bundleId: string; readonly execute?: string };

const BUNDLE_IDS: Readonly<Record<string, string>> = {
  ghostty: 'com.mitchellh.ghostty',
  'iTerm.app': 'com.googlecode.iterm2',
  WezTerm: 'com.github.wez.wezterm',
  Apple_Terminal: 'com.apple.Terminal',
  vscode: 'com.microsoft.VSCode',
};
const TMUX_PANE_PATTERN = /^%\d+$/v;

/** Single-quotes `value` for `sh`, the shell `terminal-notifier -execute` uses. */
function shellQuote(value: string): string {
  return `'${value.replaceAll("'", String.raw`'\''`)}'`;
}

/**
 * `terminal-notifier` only. `TERM_PROGRAM` names the app to activate; inside tmux the click also
 * selects the pane pi runs in. `TMUX_PANE` is checked against `%<digits>` and the socket path is
 * quoted, because `-execute` runs through a shell with a minimal environment.
 */
export function clickTarget(env: Env): ClickTarget | undefined {
  const bundleId = BUNDLE_IDS[env['TERM_PROGRAM'] ?? ''];
  if (bundleId === undefined) {
    return undefined;
  }
  const pane = env['TMUX_PANE'];
  const socket = env['TMUX']?.split(',')[0];
  if (
    pane === undefined ||
    socket === undefined ||
    socket === '' ||
    !TMUX_PANE_PATTERN.test(pane)
  ) {
    return { bundleId };
  }
  const path = env['PATH'] === undefined ? '' : `PATH=${shellQuote(env['PATH'])} `;
  const tmux = `${path}tmux -S ${shellQuote(socket)}`;
  return {
    bundleId,
    execute: `${tmux} select-window -t ${pane} && ${tmux} select-pane -t ${pane}`,
  };
}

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
export function desktopCommand(
  platform: string,
  title: string,
  body: string,
  click?: ClickTarget,
): Command | undefined {
  const safeTitle = stripControl(title);
  const safeBody = stripControl(body);
  if (platform === 'darwin' && click !== undefined) {
    return {
      command: 'terminal-notifier',
      args: [
        '-title',
        safeTitle,
        '-message',
        safeBody,
        '-group',
        'pi',
        '-activate',
        click.bundleId,
        ...(click.execute === undefined ? [] : ['-execute', click.execute]),
      ],
    };
  }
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
