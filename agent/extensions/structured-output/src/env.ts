import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import type { Deps } from './deps.ts';
import type { Loaded, SchemaEntry } from './schemas.ts';
import type { Run } from './state.ts';

/** Mutable state of one pi session. `startSession` rebuilds it on `session_start`. */
export type Session = {
  selected: SchemaEntry | undefined;
  loaded: Loaded;
  outPath: string | undefined;
  run: Run;
  /** `--schema` failed and `--structured-out` is set: the branch must not turn output back on. */
  flagFailed: boolean;
  /** Last missing branch schema (name and path) already warned about. */
  warned: string | undefined;
};

/** What the tool, the session, the settle step and the command share. */
export type Env = { readonly pi: ExtensionAPI; readonly deps: Deps; readonly session: Session };
