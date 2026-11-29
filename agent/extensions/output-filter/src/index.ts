/* oxlint-disable eslint/no-param-reassign -- the session state is a mutable holder that these helpers update */
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { isRecord } from '@devastion/pi-lib';
import { describeError } from '@devastion/pi-lib/config';
import type {
  ExtensionAPI,
  ExtensionContext,
  ToolResultEvent,
  ToolResultEventResult,
} from '@earendil-works/pi-coding-agent';

import { registerOutputFilterCommand } from './commands.ts';
import { configPath, loadConfig } from './config.ts';
import { logPath, removeOldFiles, saveFull } from './files.ts';
import { filterOutput } from './filter.ts';
import type { Filtered } from './filter.ts';
import { createState, resetState } from './state.ts';
import type { State } from './state.ts';

export type Deps = {
  /** Directory that holds `pi-output-filter/`. */
  readonly tmpDir: string;
  readonly configPath: () => string;
  readonly now: () => number;
};

export function realDeps(): Deps {
  return { tmpDir: tmpdir(), configPath, now: () => Date.now() };
}

const DIR_NAME = 'pi-output-filter';

type Block = { readonly type: string; readonly text?: string };

function textOf(content: readonly Block[]): string {
  return content
    .flatMap((block) =>
      block.type === 'text' && typeof block.text === 'string' ? [block.text] : [],
    )
    .join('\n');
}

function isActive(state: State, toolName: string): boolean {
  const enabled = state.override === undefined ? state.config.enabled : state.override === 'on';
  return (toolName === 'bash' || toolName === 'powershell') && enabled;
}

/** Warnings go to the UI, or to stderr when there is none (print and rpc-less modes). */
function warn(ctx: ExtensionContext, message: string): void {
  if (ctx.hasUI) {
    ctx.ui.notify(message, 'warning');
  } else {
    // oxlint-disable-next-line eslint/no-console -- no UI to notify, and a warning must not be lost
    console.error(message);
  }
}

function piOutputPath(details: unknown): string | undefined {
  if (!isRecord(details)) {
    return undefined;
  }
  const path = details['fullOutputPath'];
  return typeof path === 'string' ? path : undefined;
}

async function startSession(state: State, deps: Deps, ctx: ExtensionContext): Promise<void> {
  resetState(state);
  const loaded = await loadConfig(deps.configPath());
  state.config = loaded.config;
  for (const warning of loaded.warnings) {
    warn(ctx, warning);
  }
  await removeOldFiles(join(deps.tmpDir, DIR_NAME), deps.now());
}

function buildPatch(
  event: ToolResultEvent,
  filtered: Filtered,
  file: string,
): ToolResultEventResult {
  const piPath = piOutputPath(event.details);
  const untruncated = piPath === undefined ? '' : ` Untruncated output of the tool: ${piPath}.`;
  const note = `[output-filter: removed ${String(filtered.removedLines)} lines (${filtered.steps.join(', ')}).${untruncated} Full output: ${file}]`;
  const body = filtered.text.replace(/\n+$/u, '');
  const text = body === '' ? note : `${body}\n${note}`;
  // Replacing `content` drops `structuredContent` unless it is returned too.
  return {
    content: [
      { type: 'text' as const, text },
      ...event.content.filter((block) => block.type !== 'text'),
    ],
    ...(event.structuredContent === undefined
      ? {}
      : { structuredContent: event.structuredContent }),
  };
}

async function patchResult(
  state: State,
  deps: Deps,
  event: ToolResultEvent,
  ctx: ExtensionContext,
): Promise<ToolResultEventResult | undefined> {
  if (!isActive(state, event.toolName)) {
    return undefined;
  }
  const original = textOf(event.content);
  const { command } = event.input;
  const filtered =
    original === ''
      ? undefined
      : filterOutput(typeof command === 'string' ? command : undefined, original, state.config);
  if (filtered === undefined) {
    return undefined;
  }
  const root = join(deps.tmpDir, DIR_NAME);
  let file = logPath(root, ctx.sessionManager.getSessionId(), event.toolCallId);
  try {
    file = await saveFull(root, file, original);
  } catch (error: unknown) {
    // Without the full file the cut would lose output: keep the original.
    if (!state.warnedWrite) {
      state.warnedWrite = true;
      warn(ctx, `output-filter: cannot save the full output: ${describeError(error)}`);
    }
    return undefined;
  }
  state.lines += filtered.removedLines;
  state.chars += filtered.savedChars;
  for (const [source, count] of filtered.noiseHits) {
    state.hits.set(source, (state.hits.get(source) ?? 0) + count);
  }
  return buildPatch(event, filtered, file);
}

/**
 * Removes noise from `bash` and `powershell` results and keeps the full output in a file.
 * Only `content` is patched: `details`, `isError` and the exit code stay as they are.
 */
export function createOutputFilter(pi: ExtensionAPI, deps: Deps): void {
  const state = createState();

  pi.on('session_start', async (_event, ctx) => {
    await startSession(state, deps, ctx);
  });

  pi.on('tool_result', async (event, ctx) => {
    const patch = await patchResult(state, deps, event, ctx);
    return patch;
  });

  registerOutputFilterCommand(pi, state);
}

// oxlint-disable-next-line import/no-default-export -- pi loads an extension through its default export
export default function outputFilter(pi: ExtensionAPI): void {
  createOutputFilter(pi, realDeps());
}
