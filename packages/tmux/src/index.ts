import { execFileSync } from 'node:child_process';
import { defineExtensionConfig } from '@devastion/config/extension';
import { watchAgentState } from '@devastion/ui/agent-state';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { setStateArgs, unsetStateArgs } from './commands.ts';
import { name, schema } from './config.ts';
import { registerTerminal } from './terminal/index.ts';
import { execTmux } from './terminal/manager.ts';

const TMUX_TIMEOUT_MS = 1000;

function tmux(args: Array<string>): boolean {
  try {
    execFileSync('tmux', args, { stdio: 'ignore', timeout: TMUX_TIMEOUT_MS });
    return true;
  } catch {
    return false;
  }
}

function showState(pi: ExtensionAPI, pane: string): void {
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

export default function tmuxExtension(pi: ExtensionAPI): void {
  const config = defineExtensionConfig(pi, { name, schema });
  const initial = config.get();
  const pane = process.env['TMUX_PANE'];
  if (initial.enabled && process.env['TMUX'] !== undefined && pane) {
    showState(pi, pane);
  }
  if (initial.terminal.enabled && tmux(['-V'])) {
    registerTerminal(pi, () => config.get().terminal, execTmux);
  }
}
