/* oxlint-disable import/max-dependencies -- one entry that wires events, commands and the renderer */
import { join } from 'node:path';

import { completeSubcommands, isRecord } from '@devastion/pi-lib';
import { agentConfigPath } from '@devastion/pi-lib/config';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';

import { createBuffer, pushEvent } from './buffer.ts';
import type { CaptureBuffer } from './buffer.ts';
import { parseCommand, SECRET_NOTE, SUBCOMMANDS, USAGE } from './command.ts';
import { DEFAULT_CONFIG, loadConfig } from './config.ts';
import type { Config, LoadedConfig } from './config.ts';
import { describeLast } from './last.ts';
import { createRenderer } from './render.ts';
import { branchEntries, branchSummaries, highestCapture, safeJson } from './session.ts';
import {
  createPreviewCache,
  directorySize,
  pruneSessions,
  realFs,
  sessionDirName,
} from './store.ts';
import type { StoreFs } from './store.ts';
import { buildSummary, CAPTURE_ENTRY, STATE_ENTRY } from './summary.ts';
import type { Summary } from './summary.ts';
import { writeCapture } from './write.ts';

export const FLAG = 'debug-provider';
const STATUS_KEY = 'debug-provider';
const KIB = 1024;

export type Deps = {
  /** The directory that holds one subdirectory per session. */
  readonly dir: () => string;
  readonly fs: StoreFs;
  readonly now: () => number;
  readonly loadConfig: () => Promise<LoadedConfig>;
};

export function realDeps(): Deps {
  return {
    dir: () => agentConfigPath('debug-provider'),
    fs: realFs,
    now: () => Date.now(),
    loadConfig: async () => {
      const loaded = await loadConfig();
      return loaded;
    },
  };
}

type State = {
  config: Config;
  /** Saved `on` state (from the last state entry or a command). */
  on: boolean;
  request: boolean;
  /** `off` switches the `--debug-provider` flag off for the rest of the process. */
  flagCleared: boolean;
  buffer: CaptureBuffer | undefined;
  counter: number;
  warned: boolean;
  ctx: ExtensionContext | undefined;
  /** Bumped by every session_start and session_shutdown; a start that sees a change is stale. */
  generation: number;
};

/**
 * Opt-in capture of raw provider stream events (and optionally request payloads) per assistant
 * message, written to local files and summarised in a session entry without any content.
 */
// oxlint-disable-next-line eslint/max-lines-per-function -- one registration per pi event and command
export function createDebugProvider(pi: ExtensionAPI, deps: Deps): void {
  const state: State = {
    config: DEFAULT_CONFIG,
    on: false,
    request: false,
    flagCleared: false,
    buffer: undefined,
    counter: 0,
    warned: false,
    ctx: undefined,
    generation: 0,
  };

  pi.registerFlag(FLAG, {
    description: 'Capture provider stream events from the first request',
    type: 'boolean',
    default: false,
  });

  function isOn(): boolean {
    return state.on || (pi.getFlag(FLAG) === true && !state.flagCleared);
  }

  function sessionDir(ctx: ExtensionContext): string {
    return join(deps.dir(), sessionDirName(ctx.sessionManager.getSessionId()));
  }

  function showStatus(ctx: ExtensionContext): void {
    ctx.ui.setStatus(STATUS_KEY, isOn() ? '⚙ capture' : undefined);
  }

  function persist(): void {
    pi.appendEntry(STATE_ENTRY, { on: state.on, request: state.request });
  }

  function rebuild(ctx: ExtensionContext, resetCounter: boolean): void {
    const entries = branchEntries(ctx);
    const saved = entries.findLast((entry) => entry.customType === STATE_ENTRY)?.data;
    state.on = isRecord(saved) && saved['on'] === true;
    state.request =
      isRecord(saved) && typeof saved['request'] === 'boolean'
        ? saved['request']
        : state.config.captureRequest;
    const highest = highestCapture(ctx);
    state.counter = resetCounter ? highest : Math.max(state.counter, highest);
    state.buffer = undefined;
    showStatus(ctx);
  }

  function warnOnce(message: string): void {
    if (state.warned) {
      return;
    }
    state.warned = true;
    state.ctx?.ui.notify(message, 'warning');
  }

  pi.registerEntryRenderer<Summary>(CAPTURE_ENTRY, createRenderer(createPreviewCache()));

  pi.on('session_start', async (_event, ctx) => {
    state.generation += 1;
    const { generation } = state;
    const loaded = await deps.loadConfig();
    if (generation !== state.generation) {
      return;
    }
    state.ctx = ctx;
    state.warned = false;
    state.config = loaded.config;
    for (const warning of loaded.warnings) {
      ctx.ui.notify(warning, 'warning');
    }
    rebuild(ctx, true);
    await pruneSessions(deps.fs, {
      root: deps.dir(),
      currentSessionId: ctx.sessionManager.getSessionId(),
      retentionDays: state.config.retentionDays,
      nowMs: deps.now(),
    });
  });

  pi.on('session_tree', (_event, ctx) => {
    state.ctx = ctx;
    rebuild(ctx, false);
  });

  pi.on('session_shutdown', () => {
    state.generation += 1;
    state.buffer = undefined;
  });

  function limits(): { maxEvents: number; maxBytes: number } {
    return {
      maxEvents: state.config.maxEventsPerMessage,
      maxBytes: state.config.maxBytesPerMessage,
    };
  }

  pi.on('before_provider_request', (event) => {
    if (!isOn()) {
      return;
    }
    // A request that never reached message_end is replaced by this one.
    state.buffer = createBuffer(
      deps.now(),
      limits(),
      state.request ? safeJson(event.payload) : undefined,
    );
  });

  pi.on('provider_stream_event', (event) => {
    if (!isOn()) {
      return;
    }
    // Buffers open only at before_provider_request; a stream with none open is ignored.
    if (state.buffer !== undefined) {
      pushEvent(state.buffer, event.data, deps.now());
    }
  });

  pi.on('message_end', async (event, ctx) => {
    const { message } = event;
    if (message.role !== 'assistant' || !isOn()) {
      return;
    }
    const { buffer } = state;
    if (buffer === undefined) {
      return;
    }
    state.buffer = undefined;
    state.counter += 1;
    const summary = buildSummary({
      n: state.counter,
      // SAFETY: role was checked above.
      message,
      buffer,
      endedAt: deps.now(),
    });
    const dir = sessionDir(ctx);
    const written = await writeCapture(deps.fs, dir, summary, buffer);
    if (written.error !== undefined) {
      warnOnce(`debug-provider: cannot write to ${dir}: ${written.error}`);
    }
    pi.appendEntry(CAPTURE_ENTRY, written.summary);
  });

  function setCapture(ctx: ExtensionContext, on: boolean, request: boolean): void {
    state.on = on;
    state.request = request;
    state.flagCleared = !on;
    if (!on) {
      state.buffer = undefined;
    }
    persist();
    showStatus(ctx);
  }

  function requestLabel(): string {
    if (!state.request) {
      return 'off';
    }
    return isOn() ? 'on' : 'on (when capturing)';
  }

  async function status(ctx: ExtensionContext): Promise<string> {
    const size = await directorySize(deps.fs, deps.dir());
    return [
      `debug-provider: ${isOn() ? 'on' : 'off'}`,
      `request capture: ${requestLabel()}`,
      `captures this session: ${branchSummaries(ctx).length}`,
      `directory: ${deps.dir()} (${(size / KIB).toFixed(1)} KiB)`,
    ].join('\n');
  }

  function switchCapture(ctx: ExtensionContext, turnOn: boolean, requested: boolean): void {
    const request = requested || state.config.captureRequest;
    setCapture(ctx, turnOn, turnOn ? request : state.request);
    const withRequest = turnOn && request;
    const note = withRequest ? ` Request capture is on: ${SECRET_NOTE}` : '';
    ctx.ui.notify(
      `debug-provider: ${turnOn ? 'on' : 'off'}.${note}`,
      withRequest ? 'warning' : 'info',
    );
  }

  async function run(argText: string, ctx: ExtensionContext): Promise<void> {
    state.ctx = ctx;
    const command = parseCommand(argText);
    switch (command.kind) {
      case 'toggle':
      case 'on':
      case 'off': {
        const turnOn = command.kind === 'toggle' ? !isOn() : command.kind === 'on';
        switchCapture(ctx, turnOn, command.request);
        return;
      }
      case 'status': {
        ctx.ui.notify(await status(ctx), 'info');
        return;
      }
      case 'last': {
        ctx.ui.notify(await describeLast(ctx), 'info');
        return;
      }
      case 'path': {
        ctx.ui.notify(sessionDir(ctx), 'info');
        return;
      }
      case 'usage': {
        ctx.ui.notify(USAGE, 'warning');
        break;
      }
    }
  }

  pi.registerCommand('debug-provider', {
    description:
      'Capture provider stream events: /debug-provider [on [--request]|off|status|last|path]',
    getArgumentCompletions: (prefix) => completeSubcommands(SUBCOMMANDS, prefix),
    handler: async (argText, ctx) => {
      await run(argText, ctx);
    },
  });
}

// oxlint-disable-next-line import/no-default-export -- pi loads the default export of the entry
export default function debugProvider(pi: ExtensionAPI): void {
  createDebugProvider(pi, realDeps());
}
