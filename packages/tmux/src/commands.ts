import type { AgentState } from '@devastion/ui/agent-state';

/** The window option a tmux status format reads the Agent state from. */
const STATE_OPTION = '@pi_state';

// The tmux value of each Agent state. `waiting` is written `blocked`: status formats already in use match that word.
const TMUX_VALUES: Record<AgentState, string> = {
  working: 'working',
  waiting: 'blocked',
  done: 'done',
  idle: 'idle',
};

/** tmux arguments that set the state on the window holding `pane`. */
export function setStateArgs(pane: string, state: AgentState): Array<string> {
  return ['set-option', '-w', '-t', pane, STATE_OPTION, TMUX_VALUES[state]];
}

/** tmux arguments that remove the state from the window holding `pane`. */
export function unsetStateArgs(pane: string): Array<string> {
  return ['set-option', '-w', '-u', '-t', pane, STATE_OPTION];
}
