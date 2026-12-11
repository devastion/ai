// Terminal notifications (OSC 777, e.g. Ghostty) when the agent finishes and when it waits for the user. Runs in the
// interactive terminal UI only: print, JSON and RPC mode keep stdout clean. Waiting is signalled by other extensions
// with the `user:blocked` event (README). Options: src/config.ts.
import { basename } from 'node:path';
import { defineExtensionConfig } from '@devastion/config/extension';
import { APP_NAME } from '@earendil-works/pi-coding-agent';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { name, schema } from './config.ts';
import {
  FOCUS_IN,
  FOCUS_OUT,
  FOCUS_REPORTING_OFF,
  FOCUS_REPORTING_ON,
  notificationSequence,
} from './osc.ts';

const USER_BLOCKED = 'user:blocked';

const BLOCKED_PREFIXES = new Map([
  ['safety-gate', 'needs approval: '],
  ['question', 'question: '],
]);

function write(sequence: string): void {
  try {
    process.stdout.write(sequence);
  } catch {
    // A cosmetic feature never affects the session.
  }
}

function blockedBody(payload: unknown): string | undefined {
  if (
    typeof payload !== 'object' ||
    payload === null ||
    !('source' in payload) ||
    !('summary' in payload) ||
    typeof payload.source !== 'string' ||
    typeof payload.summary !== 'string'
  ) {
    return undefined;
  }
  return `${BLOCKED_PREFIXES.get(payload.source) ?? ''}${payload.summary}`;
}

export default function notify(pi: ExtensionAPI): void {
  const config = defineExtensionConfig(pi, { name, schema });
  if (!config.get().enabled) {
    return;
  }

  /** The project dir of the running terminal session; undefined outside the terminal UI. */
  let projectDir: string | undefined;
  /** Undefined until the terminal reports focus for the first time: then it counts as unfocused. */
  let focused: boolean | undefined;
  let stopFocusTracking: (() => void) | undefined;
  let stopBlockedListener: (() => void) | undefined;

  function send(body: string): void {
    if (projectDir === undefined) {
      return;
    }
    if (config.get().onlyWhenUnfocused && focused === true) {
      return;
    }
    write(notificationSequence(`${APP_NAME}: ${projectDir}`, body));
  }

  function stop(): void {
    if (stopFocusTracking !== undefined) {
      stopFocusTracking();
      stopFocusTracking = undefined;
      write(FOCUS_REPORTING_OFF);
    }
    stopBlockedListener?.();
    stopBlockedListener = undefined;
    projectDir = undefined;
    focused = undefined;
  }

  pi.on('session_start', (_event, ctx) => {
    stop();
    if (ctx.mode !== 'tui' || !ctx.hasUI) {
      return;
    }
    projectDir = basename(ctx.cwd);
    write(FOCUS_REPORTING_ON);
    stopFocusTracking = ctx.ui.onTerminalInput((data) => {
      if (data === FOCUS_IN) {
        focused = true;
      } else if (data === FOCUS_OUT) {
        focused = false;
      }
      return undefined;
    });
    stopBlockedListener = pi.events.on(USER_BLOCKED, (payload) => {
      const body = blockedBody(payload);
      if (body !== undefined) {
        send(body);
      }
    });
  });

  pi.on('session_shutdown', () => {
    stop();
  });

  pi.on('agent_settled', () => {
    send('finished');
  });
}
