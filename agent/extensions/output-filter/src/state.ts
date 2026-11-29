/* oxlint-disable eslint/no-param-reassign -- the session state is a mutable holder that these helpers update */
import { DEFAULT_CONFIG } from './config.ts';
import type { Config } from './config.ts';

export type State = {
  config: Config;
  /** `/output-filter on|off`; `undefined` follows the config. */
  override: 'on' | 'off' | undefined;
  lines: number;
  chars: number;
  hits: Map<string, number>;
  warnedWrite: boolean;
};

export function createState(): State {
  return {
    config: DEFAULT_CONFIG,
    override: undefined,
    lines: 0,
    chars: 0,
    hits: new Map(),
    warnedWrite: false,
  };
}

/** Per-session reset; the config is reloaded separately. */
export function resetState(state: State): void {
  state.override = undefined;
  state.lines = 0;
  state.chars = 0;
  state.hits = new Map();
  state.warnedWrite = false;
}
