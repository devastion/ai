/* oxlint-disable eslint/no-param-reassign -- the session state is a mutable holder of Maps, Sets and pi's context that these helpers update */
import type { ExtensionContext } from '@earendil-works/pi-coding-agent';

import type { CheckerSpec } from './checkers.ts';
import { DEFAULT_CONFIG } from './config.ts';
import type { Config } from './config.ts';
import type { Diagnostic } from './diagnostic.ts';
import type { RunOutcome } from './run.ts';

export const STATUS_KEY = 'diagnostics';
export const MESSAGE_TYPE = 'diagnostics';

export type Target = {
  readonly spec: CheckerSpec;
  readonly root: string;
  readonly binPath: string;
  readonly cwd: string;
};

export type RunResult = {
  readonly outcome: RunOutcome;
  readonly diagnostics: readonly Diagnostic[];
  /** Files of the batch, relative to cwd. */
  readonly batch: ReadonlySet<string>;
  readonly elsewhere: readonly Diagnostic[];
  readonly hadErrors: ReadonlySet<string>;
};

export type KeyState = {
  baseline: readonly Diagnostic[] | undefined;
  /** Error count per file after the last parsed run. */
  errorFiles: Map<string, number>;
};

/** Mutable state of one pi session. `resetState` clears it on `session_start`. */
export type State = {
  config: Config;
  checkers: CheckerSpec[];
  ctx: ExtensionContext | undefined;
  generation: number;
  userOff: boolean;
  ssh: boolean;
  ran: boolean;
  inFlight: number;
  inAgentRun: boolean;
  unsubscribeSsh: (() => void) | undefined;
  readonly disabled: Set<string>;
  readonly targets: Map<string, Target>;
  readonly keyStates: Map<string, KeyState>;
  readonly changed: Set<string>;
  readonly binCache: Map<string, string | undefined>;
  readonly seen: Map<string, Map<string, string>>;
};

export function createState(): State {
  return {
    config: DEFAULT_CONFIG,
    checkers: [],
    ctx: undefined,
    generation: 0,
    userOff: false,
    ssh: false,
    ran: false,
    inFlight: 0,
    inAgentRun: false,
    unsubscribeSsh: undefined,
    disabled: new Set(),
    targets: new Map(),
    keyStates: new Map(),
    changed: new Set(),
    binCache: new Map(),
    seen: new Map(),
  };
}

export function resetState(state: State): void {
  for (const collection of [
    state.disabled,
    state.targets,
    state.keyStates,
    state.changed,
    state.binCache,
    state.seen,
  ]) {
    collection.clear();
  }
  state.userOff = false;
  state.ssh = false;
  state.ran = false;
  state.inFlight = 0;
  state.inAgentRun = false;
}

export function isEnabled(state: State): boolean {
  return state.config.enabled && !state.userOff;
}

export function keyStateFor(state: State, key: string): KeyState {
  let keyState = state.keyStates.get(key);
  if (keyState === undefined) {
    keyState = { baseline: undefined, errorFiles: new Map() };
    state.keyStates.set(key, keyState);
  }
  return keyState;
}

function changedErrors(state: State): number {
  let errors = 0;
  for (const keyState of state.keyStates.values()) {
    for (const file of state.changed) {
      errors += keyState.errorFiles.get(file) ?? 0;
    }
  }
  return errors;
}

function statusText(state: State): string | undefined {
  if (state.ssh) {
    return 'diag off (ssh)';
  }
  if (!isEnabled(state)) {
    return 'diag off';
  }
  if (state.inFlight > 0) {
    return '…';
  }
  if (!state.ran) {
    return undefined;
  }
  const errors = changedErrors(state);
  return errors === 0 ? '✓' : `✗ ${errors}`;
}

export function updateStatus(state: State): void {
  state.ctx?.ui.setStatus(STATUS_KEY, statusText(state));
}

export function beginAgentRun(state: State): void {
  // agent_start also fires for retries and queued continuations of one agent run.
  if (state.inAgentRun) {
    return;
  }
  state.inAgentRun = true;
  state.changed.clear();
  for (const keyState of state.keyStates.values()) {
    keyState.baseline = undefined;
    keyState.errorFiles.clear();
  }
}

export function settleAgentRun(state: State): void {
  state.inAgentRun = false;
  // The changed set stays so that /diagnostics has something to check while pi is idle.
  for (const keyState of state.keyStates.values()) {
    keyState.baseline = undefined;
  }
}

export function setSsh(state: State, active: boolean): void {
  state.ssh = active;
  updateStatus(state);
}
