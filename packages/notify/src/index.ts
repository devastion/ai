import { basename } from 'node:path';
import { defineExtensionConfig } from '@devastion/config/extension';
import { USER_WAIT_EVENT } from '@devastion/ui/dialogs';
import { APP_NAME } from '@earendil-works/pi-coding-agent';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { name, schema } from './config.ts';
import {
  FOCUS_IN,
  FOCUS_OUT,
  FOCUS_REPORTING_OFF,
  FOCUS_REPORTING_ON,
  notificationSequence,
  tmuxPassthrough,
} from './osc.ts';

const BLOCKED_PREFIXES = new Map([
  ['safety-gate', 'needs approval: '],
  ['question', 'question: '],
]);

function write(sequence: string): void {
  try {
    process.stdout.write(sequence);
  } catch {
    return undefined;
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

  let projectDir: string | undefined;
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
    const sequence = notificationSequence(`${APP_NAME}: ${projectDir}`, body);
    write(
      process.env['TMUX'] === undefined ? sequence : tmuxPassthrough(sequence),
    );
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
    stopBlockedListener = pi.events.on(USER_WAIT_EVENT, (payload) => {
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
