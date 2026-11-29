/* oxlint-disable typescript/promise-function-async, typescript/explicit-function-return-type, typescript/explicit-module-boundary-types -- test doubles record into mutable arrays; the harness return type is inferred and exported as `Harness` */
import { createFakePiCore, createUiRecord, recordingUi } from '@devastion/pi-lib/testing';

import { createStructuredOutput } from '../src/index.ts';
import type { Deps } from '../src/index.ts';

export type FakeTool = {
  name: string;
  description: string;
  promptGuidelines?: string[];
  parameters: unknown;
  defaultActive?: boolean;
  execute: (id: string, params: unknown) => Promise<Record<string, unknown>>;
  renderResult: (
    result: Record<string, unknown>,
    options: { expanded: boolean },
    theme: { fg: (color: string, text: string) => string; bold: (text: string) => string },
  ) => { render: (width: number) => string[] };
};

export type HarnessOptions = {
  files?: Record<string, string>;
  sizes?: Record<string, number>;
  trusted?: boolean;
  hasUI?: boolean;
  cwd?: string;
  flags?: Record<string, string>;
  branch?: unknown[];
};

export const GLOBAL_DIR = '/agent/schemas';
export const CWD = '/repo';

export const OBJECT_SCHEMA = JSON.stringify({
  type: 'object',
  description: 'A verdict.',
  properties: { verdict: { type: 'string' } },
  required: ['verdict'],
});

export const VALID_SUMMARY = { headline: 'h', summary: 's', actionItems: ['a'] };

function listDir(files: Record<string, string>, dir: string): string[] {
  return Object.keys(files)
    .filter((path) => path.startsWith(`${dir}/`) && !path.slice(dir.length + 1).includes('/'))
    .map((path) => path.slice(dir.length + 1));
}

export function createHarness(options: HarnessOptions = {}) {
  const files = { ...options.files };
  const writes = new Map<string, string>();
  const stderr: string[] = [];
  const registrations: FakeTool[] = [];
  const flagNames: string[] = [];
  const ui = createUiRecord();
  const cwd = options.cwd ?? CWD;

  const core = createFakePiCore<FakeTool>({
    api: {
      registerTool: (tool: FakeTool) => {
        core.tools.set(tool.name, tool);
        registrations.push(tool);
      },
      registerFlag: (name: string) => {
        flagNames.push(name);
      },
    },
  });
  for (const [name, value] of Object.entries(options.flags ?? {})) {
    core.flags.set(name, value);
  }

  const deps: Deps = {
    fs: {
      list: (dir) => listDir(files, dir),
      read: (path) => files[path],
      size: (path) => options.sizes?.[path] ?? files[path]?.length,
    },
    globalDir: GLOBAL_DIR,
    writeOutput: (path, text) => {
      writes.set(path, text);
    },
    stderr: (text) => {
      stderr.push(text);
    },
  };

  const preset = options.branch ?? [];
  function branch(): unknown[] {
    return [...preset, ...core.entries.map((entry) => ({ type: 'custom', customType: entry.type, data: entry.data }))];
  }

  function ctx() {
    return {
      cwd,
      hasUI: options.hasUI ?? true,
      isProjectTrusted: () => options.trusted ?? true,
      sessionManager: { getBranch: branch },
      ui: recordingUi(ui),
    };
  }

  const harness = {
    core,
    deps,
    files,
    writes,
    stderr,
    registrations,
    flagNames,
    notifications: ui.notifications,
    ctx,
    tool: () => core.tools.get('structured_output'),
    messages: () => ui.notifications.map((n) => n.message),
    start: (reason = 'startup') => core.emit('session_start', { type: 'session_start', reason }, ctx()),
    tree: () => core.emit('session_tree', { type: 'session_tree' }, ctx()),
    prompt: () =>
      core.emit('before_agent_start', { type: 'before_agent_start', messageType: 'user', prompt: 'go' }, ctx()),
    call: (params: unknown, id = 'c1') => {
      const tool = core.tools.get('structured_output');
      if (tool === undefined) {
        throw new Error('structured_output is not registered');
      }
      return tool.execute(id, params);
    },
    end: (isError: boolean, toolName = 'structured_output') =>
      core.emit('tool_execution_end', { type: 'tool_execution_end', toolName, isError, result: {} }, ctx()),
    beforeSettle: (outcome = 'completed') =>
      core.emit(
        'agent_before_settle',
        { type: 'agent_before_settle', entries: [], continue: false, context: {}, outcome },
        ctx(),
      ) as Promise<{ continue?: boolean; entries?: Array<Record<string, unknown>> } | undefined>,
    settled: (aborted = false) => core.emit('agent_settled', { type: 'agent_settled', aborted }, ctx()),
    command: (args: string) => core.command('schema', args, ctx()),
    written: (path = '/repo/out.json') => {
      const text = writes.get(path);
      return text === undefined ? undefined : (JSON.parse(text) as unknown);
    },
  };
  return harness;
}

export type Harness = ReturnType<typeof createHarness>;

/** A harness with the extension loaded and `session_start` delivered. */
export async function started(options: HarnessOptions = {}): Promise<Harness> {
  const h = createHarness(options);
  createStructuredOutput(h.core.api, h.deps);
  await h.start();
  return h;
}

export const theme = { fg: (_color: string, text: string) => text, bold: (text: string) => text };
