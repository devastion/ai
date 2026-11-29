import { join } from 'node:path';

import { parseSshStatus, SSH_STATUS_EVENT, SSH_STATUS_REQUEST_EVENT } from '@devastion/pi-lib';
import { CONFIG_DIR_NAME } from '@earendil-works/pi-coding-agent';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';

import { buildCheckers } from './checkers.ts';
import { registerDiagnosticsCommand } from './commands.ts';
import { loadConfig } from './config.ts';
import { realDeps } from './deps.ts';
import type { Deps } from './deps.ts';
import { Engine } from './engine.ts';
import {
  beginAgentRun,
  createState,
  resetState,
  settleAgentRun,
  setSsh,
  updateStatus,
} from './state.ts';
import type { State } from './state.ts';
import { ToolResultHandler } from './tool-result.ts';

export { realDeps } from './deps.ts';
export type { Deps } from './deps.ts';
export { MESSAGE_TYPE, STATUS_KEY } from './state.ts';

async function loadSessionConfig(engine: Engine, ctx: ExtensionContext): Promise<void> {
  const { state, deps } = engine;
  const loaded = await loadConfig({
    globalPath: deps.globalConfigPath,
    projectPath: ctx.isProjectTrusted()
      ? join(ctx.cwd, CONFIG_DIR_NAME, 'diagnostics.json')
      : undefined,
  });
  state.config = loaded.config;
  state.checkers = buildCheckers(state.config);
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

async function startSession(
  pi: ExtensionAPI,
  engine: Engine,
  ctx: ExtensionContext,
): Promise<void> {
  const { state } = engine;
  state.ctx = ctx;
  state.generation += 1;
  engine.dispose();
  state.unsubscribeSsh?.();
  resetState(state);
  await loadSessionConfig(engine, ctx);
  state.unsubscribeSsh = followSsh(pi, state);
  updateStatus(state);
}

/**
 * Runs the project's checkers after `edit` and `write` and appends their errors to the tool result.
 * It never runs tests, never installs tools and never runs while an ssh session is active.
 */
export function createDiagnostics(pi: ExtensionAPI, deps: Deps): void {
  const state = createState();
  const engine = new Engine(pi, deps, state);
  const toolResults = new ToolResultHandler(pi, engine);

  pi.on('session_start', async (_event, ctx) => {
    await startSession(pi, engine, ctx);
  });
  pi.on('session_shutdown', () => {
    state.generation += 1;
    engine.dispose();
    state.unsubscribeSsh?.();
    state.unsubscribeSsh = undefined;
  });
  pi.on('agent_start', () => {
    beginAgentRun(state);
  });
  pi.on('agent_settled', () => {
    settleAgentRun(state);
  });
  pi.on('tool_result', async (event, ctx) => {
    const result = await toolResults.handle(event, ctx);
    return result;
  });
  registerDiagnosticsCommand(pi, engine);
}

// oxlint-disable-next-line import/no-default-export -- pi loads an extension through its default export
export default function diagnostics(pi: ExtensionAPI): void {
  createDiagnostics(pi, realDeps());
}
