import { spawnSync } from 'node:child_process';

import { interactiveCommand, requestSshStatus, subscribeSshStatus } from '@devastion/pi-lib';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

function failure(output: string): {
  result: { output: string; exitCode: number; cancelled: boolean; truncated: boolean };
} {
  return { result: { output, exitCode: 1, cancelled: false, truncated: false } };
}

export default function interactiveShell(pi: ExtensionAPI): void {
  let remote = false;
  const unsubscribe = subscribeSshStatus(pi.events, (status) => {
    remote = status.active;
  });
  pi.on('session_start', () => {
    requestSshStatus(pi.events);
  });
  pi.on('session_shutdown', () => {
    unsubscribe();
  });
  pi.on('user_bash', async (event, ctx) => {
    const command = interactiveCommand(event.command);
    if (command === undefined) {
      // oxlint-disable-next-line unicorn/no-useless-undefined -- the other branches return a result
      return undefined;
    }
    if (remote) {
      return failure(
        'Interactive commands are unavailable while SSH is connected. Disconnect first.',
      );
    }
    if (command === '') {
      return failure('Provide a command after !i.');
    }
    if (!ctx.hasUI || ctx.mode !== 'tui') {
      return failure('Interactive commands require a TUI.');
    }
    const result = await ctx.ui.custom<{
      status: number | null;
      error?: string;
      signal?: string | null;
    }>((tui, _theme, _keys, done) => {
      tui.stop();
      try {
        process.stdout.write('\u001B[2J\u001B[H');
        const shell = process.env['SHELL'];
        // oxlint-disable-next-line node/no-sync -- the terminal is exclusively owned by the child until it exits
        const child = spawnSync(
          shell === undefined || shell === '' ? '/bin/sh' : shell,
          ['-c', command],
          {
            cwd: event.cwd,
            stdio: 'inherit',
            env: process.env,
          },
        );
        done({
          status: child.status,
          ...(child.error === undefined ? {} : { error: child.error.message }),
          signal: child.signal,
        });
      } catch (error) {
        done({ status: null, error: error instanceof Error ? error.message : String(error) });
      } finally {
        tui.start();
        tui.requestRender(true);
      }
      return {
        render: () => [],
        invalidate: () => {
          /* no cached rendering */
        },
      };
    });
    const code = result.status ?? 1;
    let output = `Interactive command exited with code ${code}.`;
    if (result.error !== undefined) {
      output = `Interactive command failed: ${result.error}`;
    } else if (result.signal !== undefined && result.signal !== null) {
      output = `Interactive command terminated by ${result.signal}.`;
    }
    return { result: { output, exitCode: code, cancelled: false, truncated: false } };
  });
}
