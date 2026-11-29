/* oxlint-disable typescript/explicit-function-return-type, typescript/explicit-module-boundary-types -- the harness wires a whole fake session; its return type is inferred and exported as `Harness` */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createFakePiCore, createUiRecord, recordingUi } from '@devastion/pi-lib/testing';

import { createOutputFilter } from '../src/index.ts';

const dirs: string[] = [];

export async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'output-filter-test-'));
  dirs.push(dir);
  return dir;
}

export async function cleanup(): Promise<void> {
  await Promise.all(
    dirs.splice(0).map(async (dir) => {
      await rm(dir, { recursive: true, force: true });
    }),
  );
}

export const NOISE = Array.from({ length: 60 }, (_, i) => `npm WARN deprecated p${String(i)}@1.0.0: old`);

export type Result = { content?: Array<{ type: string; text: string }>; structuredContent?: unknown } | undefined;

export type SetupOptions = {
  config?: string;
  hasUI?: boolean;
  details?: unknown;
};

export async function setup(options: SetupOptions = {}) {
  const tmp = await tempDir();
  const configFile = join(tmp, 'output-filter.json');
  if (options.config !== undefined) {
    await writeFile(configFile, options.config);
  }
  const ui = createUiRecord();
  const core = createFakePiCore();
  createOutputFilter(core.api, {
    tmpDir: tmp,
    configPath: () => configFile,
    now: () => Date.now(),
  });
  const ctx = {
    hasUI: options.hasUI ?? true,
    sessionManager: { getSessionId: () => 'sess' },
    ui: recordingUi(ui),
  };
  await core.emit('session_start', { type: 'session_start' }, ctx);
  let n = 0;
  async function run(
    command: string,
    text: string,
    extra: { isError?: boolean; toolName?: string; toolCallId?: string } = {},
  ): Promise<Result> {
    n += 1;
    return (await core.emit(
      'tool_result',
      {
        type: 'tool_result',
        toolName: extra.toolName ?? 'bash',
        toolCallId: extra.toolCallId ?? `call-${String(n)}`,
        input: { command },
        content: [{ type: 'text', text }],
        isError: extra.isError ?? false,
        details: 'details' in options ? options.details : { fullOutputPath: '/x' },
      },
      ctx,
    )) as Result;
  }
  return { tmp, core, ctx, ui, run };
}
