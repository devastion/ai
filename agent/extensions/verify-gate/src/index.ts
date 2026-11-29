/* oxlint-disable eslint/no-param-reassign -- the session state is a mutable holder that these helpers update */
import { join } from 'node:path';

import { parseSshStatus, SSH_STATUS_EVENT, SSH_STATUS_REQUEST_EVENT } from '@devastion/pi-lib';
import { CONFIG_DIR_NAME } from '@earendil-works/pi-coding-agent';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';

import { registerVerifyGateCommand } from './commands.ts';
import { loadConfig } from './config.ts';
import { realDeps } from './deps.ts';
import type { Deps } from './deps.ts';
import { beginRun, gate } from './gate.ts';
import type { Env } from './gate.ts';
import { createState, resetState, setSsh, updateStatus } from './state.ts';
import type { State } from './state.ts';

export { realDeps } from './deps.ts';
export type { Deps } from './deps.ts';
export { MESSAGE_TYPE, STATUS_KEY } from './state.ts';

async function loadSessionConfig(env: Env, ctx: ExtensionContext): Promise<void> {
  const loaded = await loadConfig({
    globalPath: env.deps.globalConfigPath,
    // The project file can declare commands to run: read it only when the project is trusted.
    projectPath: ctx.isProjectTrusted()
      ? join(ctx.cwd, CONFIG_DIR_NAME, 'verify-gate.json')
      : undefined,
  });
  env.state.config = loaded.config;
  for (const warning of loaded.warnings) {
    ctx.ui.notify(warning, 'warning');
  }
}

function followSsh(pi: ExtensionAPI, state: State): () => void {
  const unsubscribe = pi.events.on(SSH_STATUS_EVENT, (payload) => {
    const status = parseSshStatus(payload);
    if (status !== undefined) {
      setSsh(state, status.active);
    }
  });
  pi.events.emit(SSH_STATUS_REQUEST_EVENT, {});
  return unsubscribe;
}

async function startSession(env: Env, ctx: ExtensionContext): Promise<void> {
  const { pi, state } = env;
  state.ctx = ctx;
  state.unsubscribeSsh?.();
  resetState(state);
  await loadSessionConfig(env, ctx);
  state.unsubscribeSsh = followSsh(pi, state);
  updateStatus(state);
}

/**
 * After the agent finishes a run that changed files, runs the project's checks. A failure goes
 * back to the model as one message, up to `maxRounds` times. It never runs during an ssh session.
 */
export function createVerifyGate(pi: ExtensionAPI, deps: Deps): void {
  const state = createState();
  const env: Env = { pi, deps, state };

  pi.on('session_start', async (_event, ctx) => {
    await startSession(env, ctx);
  });
  pi.on('session_shutdown', () => {
    state.controller.abort();
    state.unsubscribeSsh?.();
    state.unsubscribeSsh = undefined;
  });
  pi.on('before_agent_start', () => {
    state.round = 0;
  });
  pi.on('agent_start', async (_event, ctx) => {
    await beginRun(env, ctx);
  });
  pi.on('tool_result', (event) => {
    if ((event.toolName === 'edit' || event.toolName === 'write') && !event.isError) {
      state.edited = true;
    }
  });
  pi.on('agent_before_settle', async (event, ctx) => {
    const result = await gate(env, event, ctx);
    return result;
  });
  registerVerifyGateCommand(env);
}

// oxlint-disable-next-line import/no-default-export -- pi loads an extension through its default export
export default function verifyGate(pi: ExtensionAPI): void {
  createVerifyGate(pi, realDeps());
}
