/* oxlint-disable eslint/no-param-reassign -- the session state is a mutable holder that these helpers update */
import { DEFAULT_CONFIG } from './config.ts';
import type { Config } from './config.ts';
import type { Details } from './format.ts';
import type { Failure, RunnerName } from './types.ts';

/** Failures of one root in the last run, kept for `failed: true`. */
export type RootFailures = {
  readonly root: string;
  readonly runner: RunnerName;
  readonly failures: readonly Failure[];
};

export type LastResult = {
  readonly text: string;
  readonly isError: boolean;
  readonly details: Details;
};

/** Mutable state of one pi session. `resetState` clears it on `session_start`. */
export type State = {
  config: Config;
  runCount: number;
  last: LastResult | undefined;
  lastFailures: readonly RootFailures[];
};

export function createState(): State {
  return { config: DEFAULT_CONFIG, runCount: 0, last: undefined, lastFailures: [] };
}

export function resetState(state: State): void {
  state.runCount = 0;
  state.last = undefined;
  state.lastFailures = [];
}

/** A report number that is unique within the session. */
export function nextRunNumber(state: State): number {
  state.runCount += 1;
  return state.runCount;
}

export function setLast(state: State, last: LastResult): void {
  state.last = last;
}

export function setLastFailures(state: State, entries: readonly RootFailures[]): void {
  state.lastFailures = entries;
}
