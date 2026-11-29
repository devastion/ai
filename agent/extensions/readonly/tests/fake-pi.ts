/* oxlint-disable eslint/require-await, typescript/require-await, typescript/strict-void-return, typescript/promise-function-async, typescript/explicit-function-return-type, typescript/explicit-module-boundary-types -- test doubles record into mutable arrays; the harness return type is inferred and exported as `Harness` */
import { createFakePiCore, createUiRecord, recordingUi } from '@devastion/pi-lib/testing';

import { defaultConfig } from '../src/config.ts';
import type { ReadonlyConfig } from '../src/config.ts';
import { createReadonlyMode } from '../src/index.ts';

export type FakeTool = {
  name: string;
  defaultActive?: boolean;
  promptGuidelines?: string[];
  parameters: unknown;
  execute: (
    id: string,
    params: unknown,
    signal: AbortSignal | undefined,
    onUpdate: ((result: unknown) => void) | undefined,
    ctx: unknown,
  ) => Promise<{
    content: Array<{ type: string; text: string }>;
    details: Record<string, unknown>;
    isError?: boolean;
    terminate?: boolean;
  }>;
  renderResult: (
    result: unknown,
    options: { expanded: boolean; isPartial: boolean },
    theme: unknown,
  ) => { render: (width: number) => string[] };
};

export type HarnessOptions = {
  /** Every registered tool; `submit_plan` is added by the extension. */
  allTools?: string[];
  activeTools?: string[];
  config?: Partial<ReadonlyConfig>;
  warnings?: string[];
  hasUI?: boolean;
  cwd?: string;
  branch?: unknown[];
  flags?: Record<string, string | boolean>;
  selectAnswers?: Array<string | undefined>;
  inputAnswers?: Array<string | undefined>;
};

export const ALL_TOOLS = [
  'read',
  'grep',
  'find',
  'ls',
  'bash',
  'edit',
  'write',
  'ask_user',
  'web_search',
  'Agent',
  'get_subagent_result',
  'list_subagents',
  'codemode',
  'tool_search',
  'SubagentWorkflow',
  'steer_subagent',
  'TaskExecute',
];

export const theme = { fg: (_color: string, text: string) => text, bold: (text: string) => text };

export const PLAN = {
  goal: 'Add a flag',
  steps: [{ title: 'Edit the parser', files: ['src/a.ts'], verify: 'pnpm test' }],
};

export async function createHarness(options: HarnessOptions = {}) {
  const ui = createUiRecord();
  const selects: Array<{ title: string; options: string[]; opts: unknown }> = [];
  const inputs: string[] = [];
  const selectAnswers = [...(options.selectAnswers ?? [])];
  const inputAnswers = [...(options.inputAnswers ?? [])];
  const shortcuts: Array<{ shortcut: string; handler: (ctx: unknown) => unknown }> = [];
  const flagNames: string[] = [];
  const names = [...(options.allTools ?? ALL_TOOLS)];
  const metrics: unknown[] = [];
  const statusEvents: unknown[] = [];
  const updates: unknown[] = [];

  const core = createFakePiCore<FakeTool>({
    api: {
      registerFlag: (name: string) => {
        flagNames.push(name);
      },
      registerShortcut: (shortcut: string, shortcutOptions: { handler: (ctx: unknown) => unknown }) => {
        shortcuts.push({ shortcut, handler: shortcutOptions.handler });
      },
      registerTool: (tool: FakeTool) => {
        core.tools.set(tool.name, tool);
        names.push(tool.name);
      },
      getAllTools: () => names.map((name) => ({ name })),
    },
  });
  core.activeTools = [...(options.activeTools ?? ['read', 'bash', 'edit', 'write', 'grep'])];
  for (const [name, value] of Object.entries(options.flags ?? {})) {
    core.flags.set(name, value);
  }
  core.events.on('metrics/event/v1', (payload) => metrics.push(payload));
  core.events.on('readonly/status/v1', (payload) => statusEvents.push(payload));

  const preset = options.branch ?? [];
  function branch(): unknown[] {
    return [...preset, ...core.entries.map((entry) => ({ type: 'custom', customType: entry.type, data: entry.data }))];
  }

  function ctx() {
    return {
      cwd: options.cwd ?? '/repo',
      hasUI: options.hasUI ?? true,
      mode: 'tui',
      sessionManager: { getBranch: branch },
      ui: {
        ...recordingUi(ui),
        select: async (title: string, choices: string[], opts?: unknown) => {
          selects.push({ title, options: choices, opts });
          return selectAnswers.shift();
        },
        input: async (title: string) => {
          inputs.push(title);
          return inputAnswers.shift();
        },
      },
    };
  }

  await createReadonlyMode(core.api, {
    loadConfig: async () => ({
      config: { ...defaultConfig(), ...options.config },
      warnings: options.warnings ?? [],
    }),
  });

  const harness = {
    core,
    ui,
    selects,
    inputs,
    shortcuts,
    flagNames,
    metrics,
    statusEvents,
    updates,
    names,
    ctx,
    branch,
    messages: () => ui.notifications.map((n) => n.message),
    status: () => ui.statuses.get('readonly'),
    start: (reason = 'startup') => core.emit('session_start', { type: 'session_start', reason }, ctx()),
    tree: () => core.emit('session_tree', { type: 'session_tree' }, ctx()),
    command: (args: string) => core.command('readonly', args, ctx()),
    input: (text: string) => core.emit('input', { type: 'input', text, source: 'interactive' }, ctx()),
    beforeStart: () =>
      core.emit(
        'before_agent_start',
        { type: 'before_agent_start', messageType: 'user', prompt: 'go', systemPrompt: 'BASE' },
        ctx(),
      ) as Promise<{ systemPrompt?: string } | undefined>,
    call: (toolName: string, input: unknown) =>
      core.emit('tool_call', { type: 'tool_call', toolName, toolCallId: 'c', input }, ctx()) as Promise<
        { block?: boolean; reason?: string } | undefined
      >,
    submit: (plan: unknown = PLAN) => {
      const tool = core.tools.get('submit_plan');
      if (tool === undefined) {
        throw new Error('submit_plan is not registered');
      }
      return tool.execute('s1', plan, undefined, (result) => updates.push(result), ctx());
    },
    stateEntries: () => core.entries.filter((entry) => entry.type === 'readonly:state'),
    planEntries: () => core.entries.filter((entry) => entry.type === 'readonly:plan'),
  };
  return harness;
}

export type Harness = Awaited<ReturnType<typeof createHarness>>;

/** `block` when the `tool_call` gate blocks the call, `allow` when it lets it through. */
export async function verdict(h: Harness, tool: string, input: unknown): Promise<'allow' | 'block'> {
  const result = await h.call(tool, input);
  return result?.block === undefined ? 'allow' : 'block';
}
