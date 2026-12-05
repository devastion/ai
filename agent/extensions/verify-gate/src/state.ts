import type { ExtensionContext } from '@earendil-works/pi-coding-agent';

import { DEFAULT_CONFIG } from './config.ts';
import type { Config } from './config.ts';

export const STATUS_KEY = 'verify-gate';
export const MESSAGE_TYPE = 'verify-gate';

export type Phase = 'running' | 'pass' | 'partial' | 'fail' | undefined;

/** Mutable state of one pi session. `resetState` clears it on `session_start`. */
export type State = {
  config: Config;
  userOff: boolean;
  ssh: boolean;
  phase: Phase;
  /** Continuations done in the current user turn. */
  round: number;
  /** A successful `edit` or `write` ran since the last baseline. */
  edited: boolean;
  bashRan: boolean;
  baseline: string | undefined;
  /** Missing command/binary pairs already reported this session. */
  skipped: Set<string>;
  noChecksNoticed: boolean;
  snapshotNoticed: boolean;
  last: string;
  ctx: ExtensionContext | undefined;
  unsubscribeSsh: (() => void) | undefined;
  controller: AbortController;
};

export function createState(): State {
  return {
    config: DEFAULT_CONFIG,
    userOff: false,
    ssh: false,
    phase: undefined,
    round: 0,
    edited: false,
    bashRan: false,
    baseline: undefined,
    skipped: new Set(),
    noChecksNoticed: false,
    snapshotNoticed: false,
    last: 'no run yet',
    ctx: undefined,
    unsubscribeSsh: undefined,
    controller: new AbortController(),
  };
}

export function resetState(state: State): void {
  state.userOff = false;
  state.ssh = false;
  state.phase = undefined;
  state.round = 0;
  state.edited = false;
  state.bashRan = false;
  state.baseline = undefined;
  state.skipped = new Set();
  state.noChecksNoticed = false;
  state.snapshotNoticed = false;
  state.last = 'no run yet';
  state.controller.abort();
  state.controller = new AbortController();
}

export function isActive(state: State): boolean {
  return state.config.enabled && !state.userOff && !state.ssh;
}

function statusText(state: State): string | undefined {
  if (state.ssh) {
    return 'checks off (ssh)';
  }
  if (!state.config.enabled || state.userOff) {
    return 'checks off';
  }
  const texts = {
    running: '… checks',
    pass: '✓ checks',
    partial: '⚠ checks skipped',
    fail: '✗ checks',
  } as const;
  return state.phase === undefined ? undefined : texts[state.phase];
}

export function updateStatus(state: State): void {
  state.ctx?.ui.setStatus(STATUS_KEY, statusText(state));
}

export function setSsh(state: State, active: boolean): void {
  state.ssh = active;
  updateStatus(state);
}
