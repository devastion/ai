import { createFakePiCore, createUiRecord, recordingUi } from '@devastion/pi-lib/testing';
import type { FakePiCore, UiRecord } from '@devastion/pi-lib/testing';

import extension from '../src/index.ts';
import type { State } from '../src/index.ts';

type Tool = {
  name: string;
  execute: (
    id: string,
    args: { text: string },
    signal: AbortSignal | undefined,
    update: undefined,
    ctx: unknown,
  ) => Promise<{ content: Array<{ type: string; text?: string }>; details: State }>;
};

type Context = {
  hasUI: boolean;
  sessionManager: { getBranch: () => readonly unknown[] };
  ui: ReturnType<typeof recordingUi>;
};

export function setup(branch: readonly unknown[] = []): {
  core: FakePiCore<Tool>;
  ctx: Context;
  tool: Tool;
  ui: UiRecord;
} {
  const core = createFakePiCore<Tool>();
  const ui = createUiRecord();
  const ctx = { hasUI: true, sessionManager: { getBranch: () => branch }, ui: recordingUi(ui) };
  extension(core.api);
  const tool = core.tools.get('__TOOL_NAME__');
  if (tool === undefined) {
    throw new Error('Tool __TOOL_NAME__ was not registered');
  }
  return { core, ctx, tool, ui };
}
