/* oxlint-disable eslint/no-param-reassign -- the session state is a mutable holder that these helpers update */
import {
  completeSubcommands,
  emitMetric,
  parseSshStatus,
  SSH_STATUS_EVENT,
  SSH_STATUS_REQUEST_EVENT,
} from '@devastion/pi-lib';
import type {
  ExtensionAPI,
  ExtensionCommandContext,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';

import { configPath, DEFAULT_CONFIG, loadConfig } from './config.ts';
import type { Config } from './config.ts';
import { decide, formatTime } from './decide.ts';
import { createTracker, realFs } from './tracker.ts';
import type { Tracker, TrackerFs } from './tracker.ts';

export const BLOCK_ENTRY = 'edit-safety:block';

/** Short metric code per blocking file state; never the message or the path. */
const BLOCK_CODES = {
  untracked: 'unread-write',
  bash: 'bash-change',
  outside: 'outside-change',
  unchanged: 'unchanged',
} as const;

const KB = 1024;
const BYTES_PER_MB = KB * KB;

export type Deps = {
  readonly fs: TrackerFs;
  readonly configPath: () => string;
};

type Block = { readonly path: string; readonly reason: string; readonly at: number };

type State = {
  config: Config;
  tracker: Tracker;
  userOff: boolean;
  ssh: boolean;
  blocks: Block[];
  unsubscribeSsh: (() => void) | undefined;
};

const SUBCOMMANDS = [
  { value: 'on', description: 'Enable the checks for this session' },
  { value: 'off', description: 'Disable the checks for this session' },
] as const;

function newTracker(fs: TrackerFs, config: Config): Tracker {
  return createTracker(fs, {
    maxFiles: config.maxTrackedFiles,
    maxBytes: config.maxFileSizeMB * BYTES_PER_MB,
  });
}

/** Tracking runs unless the config is off or ssh is active; `/edit-safety off` leaves it on. */
function isTracking(state: State): boolean {
  return state.config.enabled && !state.ssh;
}

function isChecking(state: State): boolean {
  return isTracking(state) && !state.userOff;
}

function pathOf(input: Record<string, unknown>): string | undefined {
  return typeof input['path'] === 'string' ? input['path'] : undefined;
}

function describe(state: State): string {
  const header = `edit-safety: ${isChecking(state) ? 'on' : 'off'}; tracking ${String(state.tracker.size())} files; ${String(state.blocks.length)} blocks`;
  const lines = state.blocks.map(
    (block) => `  ${formatTime(block.at)} ${block.path}: ${block.reason}`,
  );
  return [header, ...lines].join('\n');
}

function describeSwitch(state: State, sub: 'on' | 'off'): string {
  if (sub === 'off') {
    return 'edit-safety checks off for this session (files are still tracked)';
  }
  if (!state.config.enabled) {
    return 'edit-safety stays off: it is disabled in the config (enabled: false)';
  }
  if (state.ssh) {
    return 'edit-safety checks on for this session, but paused while ssh is active';
  }
  return 'edit-safety checks on for this session';
}

function followSsh(pi: ExtensionAPI, state: State): () => void {
  const unsubscribe = pi.events.on(SSH_STATUS_EVENT, (payload) => {
    const status = parseSshStatus(payload);
    if (status !== undefined) {
      state.ssh = status.active;
    }
  });
  pi.events.emit(SSH_STATUS_REQUEST_EVENT, {});
  return unsubscribe;
}

type Reply = { readonly block: true; readonly reason: string } | undefined;

function resolveFor(
  state: State,
  ctx: ExtensionContext,
  input: Record<string, unknown>,
): string | undefined {
  const path = pathOf(input);
  return path === undefined ? undefined : state.tracker.resolvePath(ctx.cwd, path);
}

function checkCall(
  pi: ExtensionAPI,
  state: State,
  event: {
    readonly toolName: string;
    readonly toolCallId: string;
    readonly input: Record<string, unknown>;
  },
  ctx: ExtensionContext,
): Reply {
  const { toolName } = event;
  if (toolName === 'bash' && isTracking(state)) {
    state.tracker.beginBash(event.toolCallId);
    return undefined;
  }
  if (!isChecking(state) || (toolName !== 'edit' && toolName !== 'write')) {
    return undefined;
  }
  // A path that does not resolve is a new file, which has no prior state (edit-safety spec §2).
  const path = resolveFor(state, ctx, event.input);
  if (path === undefined) {
    return undefined;
  }
  const inspection = state.tracker.inspect(path);
  const decision = decide({
    tool: toolName,
    path,
    state: inspection.state,
    requireReadBeforeWrite: state.config.requireReadBeforeWrite,
    recordedAt: inspection.recordedAt,
    bashCommand: inspection.bashCommand,
  });
  if (!decision.block) {
    return undefined;
  }
  state.blocks.push({ path, reason: decision.reason, at: Date.now() });
  pi.appendEntry(BLOCK_ENTRY, { path, reason: decision.reason });
  emitMetric(pi.events, 'edit-safety', 'block', { reason: BLOCK_CODES[inspection.state] });
  return { block: true, reason: decision.reason };
}

function trackResult(
  state: State,
  event: {
    readonly toolName: string;
    readonly toolCallId: string;
    readonly input: Record<string, unknown>;
    readonly isError: boolean;
  },
  ctx: ExtensionContext,
): void {
  if (!isTracking(state)) {
    return;
  }
  if (event.toolName === 'bash') {
    const { command } = event.input;
    state.tracker.afterBash(event.toolCallId, typeof command === 'string' ? command : '');
  } else if (
    !event.isError &&
    (event.toolName === 'read' || event.toolName === 'edit' || event.toolName === 'write')
  ) {
    // VERIFY: `path` is the field of read, edit and write per guard's tool table; re-check on a pi upgrade.
    const path = resolveFor(state, ctx, event.input);
    if (path !== undefined) {
      state.tracker.record(path, event.toolName === 'read' ? 'read' : 'self');
    }
  }
}

function handleCommand(state: State, args: string, ctx: ExtensionCommandContext): void {
  const sub = args.trim();
  if (sub === 'on' || sub === 'off') {
    state.userOff = sub === 'off';
    ctx.ui.notify(describeSwitch(state, sub), 'info');
  } else if (sub === '') {
    ctx.ui.notify(describe(state), 'info');
  } else {
    ctx.ui.notify('usage: /edit-safety [on|off]', 'warning');
  }
}

async function startSession(
  pi: ExtensionAPI,
  state: State,
  deps: Deps,
  ctx: ExtensionContext,
): Promise<void> {
  state.unsubscribeSsh?.();
  state.userOff = false;
  state.ssh = false;
  state.blocks = [];
  const loaded = await loadConfig(deps.configPath());
  state.config = loaded.config;
  state.tracker = newTracker(deps.fs, loaded.config);
  for (const warning of loaded.warnings) {
    ctx.ui.notify(warning, 'warning');
  }
  state.unsubscribeSsh = followSsh(pi, state);
}

/**
 * Blocks `edit` and `write` on an existing file that changed since the agent last read or wrote
 * it (edit-safety spec §4). Does nothing during an ssh session.
 */
export function createEditSafety(pi: ExtensionAPI, deps: Deps): void {
  const state: State = {
    config: DEFAULT_CONFIG,
    tracker: newTracker(deps.fs, DEFAULT_CONFIG),
    userOff: false,
    ssh: false,
    blocks: [],
    unsubscribeSsh: undefined,
  };

  pi.on('session_start', async (_event, ctx) => {
    await startSession(pi, state, deps, ctx);
  });
  pi.on('session_shutdown', () => {
    state.unsubscribeSsh?.();
    state.unsubscribeSsh = undefined;
  });
  pi.on('tool_call', (event, ctx) => checkCall(pi, state, event, ctx));
  pi.on('tool_result', (event, ctx) => {
    trackResult(state, event, ctx);
  });
  pi.registerCommand('edit-safety', {
    description: 'Show edit-safety status, or turn it on or off for this session',
    getArgumentCompletions: (prefix) => completeSubcommands(SUBCOMMANDS, prefix),
    handler: async (args, ctx) => {
      handleCommand(state, args, ctx);
      await Promise.resolve();
    },
  });
}

// oxlint-disable-next-line import/no-default-export -- pi loads the default export of the extension entry
export default function editSafety(pi: ExtensionAPI): void {
  createEditSafety(pi, { fs: realFs, configPath });
}
