import { execFile } from 'node:child_process';
import { basename } from 'node:path';

import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import { glyphs } from '../lib/ui/tokens.ts';

const FOCUS_REPORTING_ON = '\u001b[?1004h';
const FOCUS_REPORTING_OFF = '\u001b[?1004l';
const FOCUS_IN = '\u001b[I';
const FOCUS_OUT = '\u001b[O';

function write(sequence: string): void {
  try {
    process.stdout.write(sequence);
  } catch {
    // A closed or broken stdout must not crash the extension.
  }
}

function run(command: string, args: Array<string>): void {
  execFile(command, args, () => undefined);
}

export default function notify(pi: ExtensionAPI): void {
  let project: string | undefined;
  let focused: boolean | undefined;
  let stopTracking: (() => void) | undefined;

  function setTmuxIcon(icon: string): void {
    const pane = process.env.TMUX_PANE;
    if (pane) {
      run('tmux', ['set-window-option', '-t', pane, '@notify-icon', icon]);
    }
  }

  function stop(): void {
    stopTracking?.();
    stopTracking = undefined;
    if (project !== undefined) {
      write(FOCUS_REPORTING_OFF);
      setTmuxIcon('');
    }
    project = undefined;
    focused = undefined;
  }

  pi.on('session_start', (_event, ctx) => {
    stop();
    if (ctx.mode !== 'tui' || !ctx.hasUI || !process.stdout.isTTY) {
      return;
    }
    project = basename(ctx.cwd);
    write(FOCUS_REPORTING_ON);
    stopTracking = ctx.ui.onTerminalInput((data) => {
      if (data === FOCUS_IN) {
        focused = true;
      } else if (data === FOCUS_OUT) {
        focused = false;
      }
      return undefined;
    });
  });

  pi.on('session_shutdown', stop);
  pi.on('agent_start', () => setTmuxIcon(''));
  pi.on('agent_settled', (_event, ctx) => {
    if (
      ctx.mode !== 'tui' ||
      !ctx.hasUI ||
      project === undefined ||
      focused === true
    ) {
      return;
    }
    run('notify', ['Ready for input', `Pi: ${project}`]);
    setTmuxIcon(glyphs().check);
  });
}
