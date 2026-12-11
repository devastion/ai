import { describe, expect, it } from 'vite-plus/test';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import {
  INITIAL_STATE,
  nextAgentState,
  watchAgentState,
} from '../src/agent-state.ts';
import type {
  AgentState,
  AgentStateEvent,
  AgentStateMachine,
} from '../src/agent-state.ts';
import { USER_WAIT_EVENT } from '../src/dialogs.ts';

function run(
  events: ReadonlyArray<AgentStateEvent>,
  from: AgentStateMachine = INITIAL_STATE,
): AgentState {
  return events.reduce(nextAgentState, from).state;
}

describe('nextAgentState', () => {
  it('works from agent_start until a completed run settles as done', () => {
    expect(run([{ type: 'agent_start' }])).toBe('working');
    expect(
      run([{ type: 'agent_start' }, { type: 'agent_settled', aborted: false }]),
    ).toBe('done');
  });

  it('settles an interrupted run as idle, not done', () => {
    expect(
      run([{ type: 'agent_start' }, { type: 'agent_settled', aborted: true }]),
    ).toBe('idle');
  });

  it('waits during a User wait and works again once it is answered', () => {
    const waiting = [{ type: 'agent_start' }, { type: 'user_wait' }] as const;
    expect(run(waiting)).toBe('waiting');
    expect(run([...waiting, { type: 'prompt_end' }])).toBe('working');
  });

  it('returns to the state before the wait when no run is in progress', () => {
    const done: Array<AgentStateEvent> = [
      { type: 'agent_start' },
      { type: 'agent_settled', aborted: false },
    ];
    expect(run([...done, { type: 'user_wait' }, { type: 'prompt_end' }])).toBe(
      'done',
    );
    expect(run([{ type: 'user_wait' }, { type: 'prompt_end' }])).toBe('idle');
  });

  it('ignores a prompt end that ends no User wait', () => {
    expect(run([{ type: 'agent_start' }, { type: 'prompt_end' }])).toBe(
      'working',
    );
  });
});

type Handler = (event: unknown, ctx: unknown) => void;

function drive(mode: 'tui' | 'print') {
  const handlers = new Map<string, Handler>();
  const listeners = new Map<string, (payload?: unknown) => void>();
  const log: Array<string> = [];
  const fake = {
    on: (event: string, handler: Handler) => {
      handlers.set(event, handler);
    },
    events: {
      on: (channel: string, handler: (payload?: unknown) => void) => {
        listeners.set(channel, handler);
        return () => listeners.delete(channel);
      },
    },
  };
  watchAgentState(
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion, quality/no-chained-type-assertions -- a deliberately partial fake of Pi's API
    fake as unknown as ExtensionAPI,
    {
      start: () => log.push('start'),
      change: (state, wait) =>
        log.push(
          wait === undefined ? state : `${state}:${wait.kind}:${wait.summary}`,
        ),
      stop: () => log.push('stop'),
    },
  );
  const emit = (event: string, payload: unknown = {}) =>
    handlers.get(event)?.(payload, { mode, hasUI: true });
  return {
    emit,
    wait: (payload?: unknown) => listeners.get(USER_WAIT_EVENT)?.(payload),
    log,
  };
}

describe('watchAgentState', () => {
  it('reports each change of an interactive session once, then its end', () => {
    const session = drive('tui');
    session.emit('session_start');
    session.emit('agent_start');
    session.wait();
    session.emit('ui_prompt_end');
    session.emit('agent_settled', { aborted: false });
    session.emit('agent_settled', { aborted: false });
    session.emit('session_shutdown');
    expect(session.log).toEqual([
      'start',
      'working',
      'waiting',
      'working',
      'done',
      'stop',
    ]);
  });

  it('passes the dialog that the agent waits for, and drops it once it resumes', () => {
    const session = drive('tui');
    session.emit('session_start');
    session.emit('agent_start');
    session.wait({ source: 'ask', kind: 'confirm', summary: 'Delete build?' });
    session.emit('ui_prompt_end');
    expect(session.log).toEqual([
      'start',
      'working',
      'waiting:confirm:Delete build?',
      'working',
    ]);
  });

  it('reports nothing for a print-mode run (a Subagent)', () => {
    const session = drive('print');
    session.emit('session_start');
    session.emit('agent_start');
    session.emit('session_shutdown');
    expect(session.log).toEqual([]);
  });
});
