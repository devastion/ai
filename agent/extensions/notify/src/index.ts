import { platform } from 'node:process';

import { completeSubcommands } from '@devastion/pi-lib';
import { agentConfigPath } from '@devastion/pi-lib/config';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import { runCommand } from './commands.ts';
import { loadConfig } from './config.ts';
import { Notifier } from './notifier.ts';
import type { Deps } from './notifier.ts';

const NOTIFY_SUBCOMMANDS = [
  { value: 'test', description: 'Send a test notification' },
  { value: 'on', description: 'Enable notifications' },
  { value: 'off', description: 'Disable notifications' },
  { value: 'mute', description: 'Mute for <minutes>' },
] as const;

export function defaultDeps(): Deps {
  return {
    loadConfig: async () => {
      const result = await loadConfig(agentConfigPath('notify.json'));
      return result;
    },
    clock: {
      now: () => Date.now(),
      setTimer: (run, ms) => {
        const timer = setTimeout(run, ms);
        return () => {
          clearTimeout(timer);
        };
      },
    },
    env: process.env,
    platform,
    fetch,
  };
}

/** Wires pi events to the notifier. Exported with injectable deps for tests. */
export function createNotify(pi: ExtensionAPI, deps: Deps): Notifier {
  const notifier = new Notifier(pi, deps);
  pi.on('session_start', async (_event, ctx) => {
    await notifier.start(ctx);
  });
  pi.on('session_shutdown', (_event, ctx) => {
    notifier.stop(ctx);
  });
  pi.on('agent_start', () => {
    notifier.onAgentStart();
  });
  // VERIFY (pi 1.7.0): `agent_settled` carries only `{ aborted }`. A failed run is told apart by the
  // last assistant message's `stopReason`, read from the branch (src/run.ts).
  pi.on('agent_settled', async (event, ctx) => {
    await notifier.onAgentSettled(event.aborted, ctx);
  });
  pi.on('ui_prompt_start', (event) => {
    notifier.onPromptStart(event);
  });
  pi.on('ui_prompt_end', (event) => {
    notifier.onPromptEnd(event);
  });
  pi.registerCommand('notify', {
    description: 'Notifications: test | on | off | mute <minutes>',
    getArgumentCompletions: (prefix) => completeSubcommands(NOTIFY_SUBCOMMANDS, prefix),
    handler: async (args, ctx) => {
      await runCommand(args, ctx, notifier);
    },
  });
  return notifier;
}

/** Tells you when pi needs you: a run ended, or a dialog is waiting. */
// oxlint-disable-next-line import/no-default-export -- pi loads an extension through its default export
export default function notify(pi: ExtensionAPI): void {
  createNotify(pi, defaultDeps());
}
