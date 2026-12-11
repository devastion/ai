import { accessSync, constants } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';
import type {
  AgentPayload,
  PayloadState,
} from '@devastion/hammerspoon-spoon/payload';

export interface PayloadContext {
  id: string;
  cwd: string;
  pid: number;
  env: NodeJS.ProcessEnv;
  /** The absolute path of tmux, when it is on PATH. */
  tmuxBin: string | undefined;
}

/** The absolute path of an executable on `path` (a PATH value), if any. */
export function findExecutable(
  name: string,
  path: string | undefined,
): string | undefined {
  for (const dir of (path ?? '').split(delimiter)) {
    if (!isAbsolute(dir)) {
      continue;
    }
    const candidate = join(dir, name);
    try {
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch {
      continue;
    }
  }
  return undefined;
}

export function buildPayload(
  context: PayloadContext,
  state: PayloadState,
  at: number,
): AgentPayload {
  const payload: AgentPayload = {
    id: context.id,
    state,
    cwd: context.cwd,
    pid: context.pid,
    at,
  };
  const pane = context.env['TMUX_PANE'];
  // $TMUX is "<socket path>,<server pid>,<session index>".
  const socket = context.env['TMUX']?.split(',')[0];
  if (pane && socket && context.tmuxBin !== undefined) {
    payload.tmuxPane = pane;
    payload.tmuxSocket = socket;
    payload.tmuxBin = context.tmuxBin;
  }
  return payload;
}

/**
 * The JavaScript hs2 runs in Hammerspoon 2. The payload is embedded as JSON, which is a valid JavaScript literal, so
 * no value can break out of it. Optional calls keep it harmless when the Spoon is not loaded.
 */
export function handleScript(payload: AgentPayload): string {
  return `hs.spoons.Pi?.handle?.(${JSON.stringify(payload)})\n`;
}
