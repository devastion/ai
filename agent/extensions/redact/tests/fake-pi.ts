/* oxlint-disable typescript/promise-function-async, eslint/require-await -- test doubles forward promises from the fake core */
/* oxlint-disable typescript/explicit-function-return-type, typescript/explicit-module-boundary-types -- the harness wires a whole fake session; its return type is inferred and exported as `Harness` */
import { createFakePiCore, createUiRecord, recordingUi } from '@devastion/pi-lib/testing';

import { createRedact } from '../src/index.ts';

export type HarnessOptions = {
  env?: Record<string, string>;
  files?: Record<string, string>;
  configPath?: string;
  cwd?: string;
  hasUI?: boolean;
};

export const NO_CONFIG = '/nonexistent/redact.json';

export function createHarness(options: HarnessOptions = {}) {
  const cwd = options.cwd ?? '/repo';
  const files = options.files ?? {};
  const ui = createUiRecord();
  const core = createFakePiCore();
  const ctx = { cwd, ui: recordingUi(ui), hasUI: options.hasUI ?? true };
  createRedact(core.api, {
    configPath: options.configPath ?? NO_CONFIG,
    source: {
      env: options.env ?? {},
      listDir: (dir) =>
        Object.keys(files)
          .filter((path) => path.startsWith(`${dir}/`))
          .map((path) => path.slice(dir.length + 1)),
      fileSize: (path) => files[path]?.length,
      readFile: (path) => files[path],
    },
  });
  return {
    core,
    ctx,
    notifications: ui.notifications,
    start: () => core.emit('session_start', { type: 'session_start' }, ctx),
    result: async (text: string, extra: Record<string, unknown> = {}) =>
      core.emit(
        'tool_result',
        {
          type: 'tool_result',
          toolName: 'bash',
          toolCallId: 'c1',
          input: {},
          content: [{ type: 'text', text }],
          isError: false,
          ...extra,
        },
        ctx,
      ),
    call: async (toolName: string, input: Record<string, unknown>) =>
      core.emit('tool_call', { type: 'tool_call', toolName, toolCallId: 'c2', input }, ctx),
    command: async (args: string) => core.command('redact', args, ctx),
  };
}

export type Harness = ReturnType<typeof createHarness>;
