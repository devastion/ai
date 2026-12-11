import type {
  ExtensionAPI,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';
import { USER_WAIT_EVENT } from './dialogs.ts';

export type AgentState = 'working' | 'waiting' | 'done' | 'idle';

export interface AgentStateListener {
  start(ctx: ExtensionContext): void;
  change(state: AgentState): void;
  stop(): void;
}

export type AgentStateEvent =
  | { type: 'agent_start' }
  | { type: 'user_wait' }
  | { type: 'prompt_end' }
  | { type: 'agent_settled'; aborted: boolean };

export interface AgentStateMachine {
  state: AgentState;
  running: boolean;
  beforeWait: AgentState;
}

export const INITIAL_STATE: AgentStateMachine = {
  state: 'idle',
  running: false,
  beforeWait: 'idle',
};

export function nextAgentState(
  current: AgentStateMachine,
  event: AgentStateEvent,
): AgentStateMachine {
  switch (event.type) {
    case 'agent_start': {
      return { state: 'working', running: true, beforeWait: 'working' };
    }
    case 'user_wait': {
      return current.state === 'waiting'
        ? current
        : { ...current, state: 'waiting', beforeWait: current.state };
    }
    case 'prompt_end': {
      if (current.state !== 'waiting') {
        return current;
      }
      return {
        ...current,
        state: current.running ? 'working' : current.beforeWait,
      };
    }
    case 'agent_settled': {
      const state = event.aborted ? 'idle' : 'done';
      return { state, running: false, beforeWait: state };
    }
  }
}

export function watchAgentState(
  pi: Pick<ExtensionAPI, 'on' | 'events'>,
  listener: AgentStateListener,
): void {
  let machine: AgentStateMachine | undefined;
  let stopWaitListener: (() => void) | undefined;

  function step(event: AgentStateEvent): void {
    if (machine === undefined) {
      return;
    }
    const next = nextAgentState(machine, event);
    const changed = next.state !== machine.state;
    machine = next;
    if (changed) {
      listener.change(next.state);
    }
  }

  function end(): void {
    if (machine === undefined) {
      return;
    }
    stopWaitListener?.();
    stopWaitListener = undefined;
    machine = undefined;
    listener.stop();
  }

  pi.on('session_start', (_event, ctx) => {
    end();
    if (ctx.mode !== 'tui' || !ctx.hasUI) {
      return;
    }
    machine = INITIAL_STATE;
    stopWaitListener = pi.events.on(USER_WAIT_EVENT, () => {
      step({ type: 'user_wait' });
    });
    listener.start(ctx);
  });
  pi.on('session_shutdown', () => {
    end();
  });
  pi.on('agent_start', () => {
    step({ type: 'agent_start' });
  });
  pi.on('ui_prompt_end', () => {
    step({ type: 'prompt_end' });
  });
  pi.on('agent_settled', (event) => {
    step({ type: 'agent_settled', aborted: event.aborted });
  });
}
