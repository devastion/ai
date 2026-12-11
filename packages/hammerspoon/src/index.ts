import { spawn, spawnSync } from 'node:child_process';
import { defineExtensionConfig } from '@devastion/config/extension';
import type {
  PayloadState,
  PayloadWait,
} from '@devastion/hammerspoon-spoon/payload';
import { watchAgentState } from '@devastion/ui/agent-state';
import type { AgentState } from '@devastion/ui/agent-state';
import type { UserWait } from '@devastion/ui/dialogs';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { name, schema } from './config.ts';
import {
  buildPayload,
  findExecutable,
  handleScript,
  summarizeReply,
} from './payload.ts';
import type { PayloadContext, PayloadDetails } from './payload.ts';

const HEARTBEAT_MS = 5 * 60_000;
const HS2_TIMEOUT_MS = 2000;
const HS2_ARGS = ['--no-prompt'];

function waitOf(wait: UserWait | undefined): PayloadWait | undefined {
  return wait === undefined
    ? undefined
    : { kind: wait.kind, summary: wait.summary };
}

export default function hammerspoon(pi: ExtensionAPI): void {
  const config = defineExtensionConfig(pi, { name, schema });
  const found = findExecutable('hs2', process.env['PATH']);
  if (!config.get().enabled || found === undefined) {
    return;
  }
  const hs2 = found;

  let context: PayloadContext | undefined;
  let details: PayloadDetails = {};
  let state: AgentState = 'idle';
  let heartbeat: NodeJS.Timeout | undefined;
  let queue = Promise.resolve();

  function script(next: PayloadState): string | undefined {
    return context === undefined
      ? undefined
      : handleScript(
          buildPayload(context, next, Date.now(), {
            ...details,
            name: pi.getSessionName(),
          }),
        );
  }

  function send(next: PayloadState): void {
    const input = script(next);
    if (input === undefined) {
      return;
    }
    queue = queue.then(
      () =>
        new Promise<void>((resolve) => {
          const child = spawn(hs2, HS2_ARGS, {
            stdio: ['pipe', 'ignore', 'ignore'],
            timeout: HS2_TIMEOUT_MS,
          });
          child.on('error', () => resolve());
          child.on('close', () => resolve());
          child.stdin.on('error', () => undefined);
          child.stdin.end(input);
        }),
    );
  }

  function setHeartbeat(active: boolean): void {
    if (active && heartbeat === undefined) {
      heartbeat = setInterval(() => send(state), HEARTBEAT_MS);
      heartbeat.unref();
    } else if (!active && heartbeat !== undefined) {
      clearInterval(heartbeat);
      heartbeat = undefined;
    }
  }

  pi.on('agent_end', (event) => {
    details = { ...details, last: summarizeReply(event.messages) };
  });

  watchAgentState(pi, {
    start: (ctx) => {
      context = {
        id: `${process.pid}:${ctx.sessionManager.getSessionId()}`,
        cwd: ctx.cwd,
        pid: process.pid,
        env: process.env,
        tmuxBin: findExecutable('tmux', process.env['PATH']),
      };
      state = 'idle';
      details = {};
      send(state);
    },
    change: (next, wait) => {
      state = next;
      details = { ...details, wait: waitOf(wait) };
      setHeartbeat(next === 'working' || next === 'waiting');
      send(next);
    },
    stop: () => {
      setHeartbeat(false);
      const input = script('ended');
      if (input !== undefined) {
        spawnSync(hs2, HS2_ARGS, {
          input,
          stdio: ['pipe', 'ignore', 'ignore'],
          timeout: HS2_TIMEOUT_MS,
        });
      }
      context = undefined;
    },
  });
}
