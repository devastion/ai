/* oxlint-disable eslint/no-param-reassign -- the session state is a mutable holder that these helpers update */
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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
  return (
    (toolName === 'bash' || toolName === 'powershell') && state.config.enabled && !state.userOff
  );
}

async function startSession(state: State, deps: Deps, ctx: ExtensionContext): Promise<void> {
  resetState(state);
  const loaded = await loadConfig(deps.configPath());
  state.config = loaded.config;
  for (const warning of loaded.warnings) {
    ctx.ui.notify(warning, 'warning');
  }
  await removeOldFiles(join(deps.tmpDir, DIR_NAME), deps.now());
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
  const file = logPath(root, ctx.sessionManager.getSessionId(), event.toolCallId);
  try {
    await saveFull(root, file, original);
  } catch (error: unknown) {
    // Without the full file the cut would lose output: keep the original.
    if (!state.warnedWrite) {
      state.warnedWrite = true;
      ctx.ui.notify(
        `output-filter: cannot save the full output: ${describeError(error)}`,
        'warning',
      );
    }
    return undefined;
  }
  state.lines += filtered.removedLines;
  state.chars += filtered.savedChars;
  for (const [source, count] of filtered.noiseHits) {
    state.hits.set(source, (state.hits.get(source) ?? 0) + count);
  }
  const note = `[output-filter: removed ${String(filtered.removedLines)} lines (${filtered.steps.join(', ')}). Full output: ${file}]`;
  const text = `${filtered.text.replace(/\n+$/u, '')}\n${note}`;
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
