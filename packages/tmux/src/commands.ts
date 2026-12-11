import type { AgentState } from '@devastion/ui/agent-state';

const STATE_OPTION = '@pi_state';

const TMUX_VALUES: Record<AgentState, string> = {
  working: 'working',
  waiting: 'blocked',
  done: 'done',
  idle: 'idle',
};

export function setStateArgs(pane: string, state: AgentState): Array<string> {
  return ['set-option', '-w', '-t', pane, STATE_OPTION, TMUX_VALUES[state]];
}

export function unsetStateArgs(pane: string): Array<string> {
  return ['set-option', '-w', '-u', '-t', pane, STATE_OPTION];
}
