import { execFileSync } from 'node:child_process';
import { defineExtensionConfig } from '@devastion/config/extension';
import { watchAgentState } from '@devastion/ui/agent-state';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { setStateArgs, unsetStateArgs } from './commands.ts';
import { name, schema } from './config.ts';

const TMUX_TIMEOUT_MS = 1000;

// Synchronous, so writes land in order and the last one finishes before Pi exits; each takes a few milliseconds.
function tmux(args: Array<string>): void {
  try {
    execFileSync('tmux', args, { stdio: 'ignore', timeout: TMUX_TIMEOUT_MS });
  } catch {
    return undefined;
  }
}

export default function tmuxState(pi: ExtensionAPI): void {
  const config = defineExtensionConfig(pi, { name, schema });
  const pane = process.env['TMUX_PANE'];
  if (!config.get().enabled || process.env['TMUX'] === undefined || !pane) {
    return;
  }

  watchAgentState(pi, {
    start: () => {
      tmux(setStateArgs(pane, 'idle'));
    },
    change: (state) => {
      tmux(setStateArgs(pane, state));
    },
    stop: () => {
      tmux(unsetStateArgs(pane));
    },
  });
}
