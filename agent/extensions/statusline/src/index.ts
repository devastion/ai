import { watch } from 'node:fs';
import { stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { completeSubcommands } from '@devastion/pi-lib';
import { getAgentDir } from '@earendil-works/pi-coding-agent';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import { loadConfig } from './config.ts';
import { Controller } from './controller.ts';
import type { Deps } from './controller.ts';

const SUBCOMMANDS = [
  { value: 'reload', description: 'Reload the config and refresh git' },
] as const;

/** Watches the git dir, not the HEAD file: git replaces HEAD by rename, which ends a file watch. */
function watchHead(gitDir: string, onChange: () => void): { close: () => void } {
  const watcher = watch(gitDir, { persistent: false }, (_event, filename) => {
    if (filename === 'HEAD') {
      onChange();
    }
  });
  watcher.on('error', () => {
    watcher.close();
  });
  return watcher;
}

async function gitDirIdentity(gitDir: string): Promise<string | undefined> {
  try {
    const info = await stat(gitDir, { bigint: true });
    return info.isDirectory() && info.ino !== 0n
      ? `${String(info.dev)}:${String(info.ino)}:${String(info.birthtimeNs)}`
      : undefined;
  } catch {
    // A Git path without a filesystem identity is not proof of continuity across reload.
    return undefined;
  }
}

export function defaultDeps(): Deps {
  return {
    loadConfig: async () => {
      const result = await loadConfig(join(getAgentDir(), 'statusline.json'));
      return result;
    },
    watchHead,
    gitDirIdentity,
    home: homedir,
  };
}

function onSession(pi: ExtensionAPI, controller: Controller): void {
  pi.on('session_start', async (_event, ctx) => {
    await controller.start(ctx);
  });
  pi.on('session_shutdown', () => {
    controller.stop();
  });
  pi.on('session_info_changed', (event) => {
    controller.onSessionName(event.name);
  });
  pi.on('session_tree', (_event, ctx) => {
    controller.onBranchChange(ctx);
  });
  pi.on('mcp_servers_change', (event, ctx) => {
    controller.syncMcp(ctx, event.servers);
  });
}

function onModelAndUsage(pi: ExtensionAPI, controller: Controller): void {
  pi.on('model_select', (event, ctx) => {
    controller.onModelSelect(event.model, ctx);
  });
  pi.on('thinking_level_select', (event) => {
    controller.onThinking(event.level);
  });
  pi.on('message_end', (_event, ctx) => {
    controller.onMessageEnd(ctx);
  });
  pi.on('session_compact', (_event, ctx) => {
    controller.onMessageEnd(ctx);
  });
  pi.on('after_provider_response', (event, ctx) => {
    controller.onProviderResponse(event.headers, ctx);
  });
}

function onRun(pi: ExtensionAPI, controller: Controller): void {
  pi.on('agent_start', () => {
    controller.onAgentStart();
  });
  pi.on('agent_settled', () => {
    controller.onAgentSettled();
  });
  pi.on('tool_result', (event) => {
    controller.onToolResult(event);
  });
  pi.registerCommand('statusline', {
    description: 'Footer; subcommand: reload (reload the config and refresh git)',
    getArgumentCompletions: (prefix) => completeSubcommands(SUBCOMMANDS, prefix),
    handler: async (args, ctx) => {
      if (args.trim() === 'reload') {
        await controller.reload(ctx);
      } else {
        ctx.ui.notify('statusline: usage /statusline reload', 'info');
      }
    },
  });
}

/** Wires pi events to the controller. Exported with injectable deps for tests. */
export function createStatusline(pi: ExtensionAPI, deps: Deps): Controller {
  const controller = new Controller(pi, deps);
  onSession(pi, controller);
  onModelAndUsage(pi, controller);
  onRun(pi, controller);
  return controller;
}

/** The footer: two lines of session state and resource use. */
export default function statusline(pi: ExtensionAPI): void {
  createStatusline(pi, defaultDeps());
}
