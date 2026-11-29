/* oxlint-disable typescript/promise-function-async -- test doubles forward to the fake core */
/* oxlint-disable typescript/explicit-function-return-type, typescript/explicit-module-boundary-types -- the harness wires a whole fake session; its return type is inferred and exported as `Harness` */
import { createFakePiCore, createUiRecord, recordingUi } from '@devastion/pi-lib/testing';

import { createScopedRules } from '../src/index.ts';
import type { Deps } from '../src/index.ts';

export const SQL_RULE = '---\ndescription: SQL rules\nglobs: ["migrations/**", "**/*.sql"]\n---\n- be reversible';

export type HarnessOptions = {
  /** Rule files by directory, then file name. */
  dirs?: Record<string, Record<string, string>>;
  trusted?: boolean;
  cwd?: string;
  hasUI?: boolean;
};

export const GLOBAL_DIR = '/agent/rules';
export const PROJECT_DIR = '/repo/.pi/rules';

export function createHarness(options: HarnessOptions = {}) {
  const cwd = options.cwd ?? '/repo';
  const dirs = options.dirs ?? { [GLOBAL_DIR]: { 'sql.md': SQL_RULE } };
  const ui = createUiRecord();
  const branch: unknown[] = [];
  const core = createFakePiCore();

  const deps: Deps = {
    fs: {
      listMarkdown: (dir) => Object.keys(dirs[dir] ?? {}).toSorted(),
      readFile: (path) => {
        const file = path.slice(path.lastIndexOf('/') + 1);
        const dir = path.slice(0, path.lastIndexOf('/'));
        const content = dirs[dir]?.[file];
        if (content === undefined) {
          throw new Error(`no file ${path}`);
        }
        return content;
      },
      join: (dir, file) => `${dir}/${file}`,
    },
    globalDir: () => GLOBAL_DIR,
    projectDir: () => PROJECT_DIR,
  };

  const ctx = {
    cwd,
    hasUI: options.hasUI ?? true,
    isProjectTrusted: () => options.trusted ?? true,
    sessionManager: { getBranch: () => [...branch] },
    ui: recordingUi(ui),
  };

  createScopedRules(core.api, deps);
  let counter = 0;

  const harness = {
    core,
    ctx,
    branch,
    dirs,
    notifications: ui.notifications,
    start: () => core.emit('session_start', { type: 'session_start' }, ctx),
    /** A tool call, as the agent loop sends it. */
    call: (toolName: string, input: Record<string, unknown>, parentToolCallId?: string) =>
      core.emit('tool_call', { type: 'tool_call', toolName, input, toolCallId: 'c', parentToolCallId }, ctx),
    turn: () => core.emit('turn_start', { type: 'turn_start' }, ctx),
    /** A tool result; the patched content is stored in the branch as the session would. */
    result: async (toolName: string, input: Record<string, unknown>, isError = false) => {
      counter += 1;
      const content = [{ type: 'text', text: `output ${String(counter)}` }];
      const patch = (await core.emit(
        'tool_result',
        { type: 'tool_result', toolName, input, content, isError, toolCallId: `r${String(counter)}` },
        ctx,
      )) as { content?: Array<{ text: string }> } | undefined;
      const final = patch?.content ?? content;
      branch.push({ type: 'message', message: { role: 'toolResult', toolName, content: final } });
      return final.map((part) => part.text).join('\n');
    },
    read: (path: string) => harness.result('read', { path }),
    command: (args: string) => core.command('rules', args, ctx),
    last: () => ui.notifications.at(-1)?.message ?? '',
    /** Adds what the fake core recorded with `appendEntry` to the branch. */
    syncEntries: () => {
      for (const entry of core.entries.splice(0)) {
        branch.push({ type: 'custom', customType: entry.type, data: entry.data });
      }
    },
  };
  return harness;
}

export type Harness = ReturnType<typeof createHarness>;

export async function started(options: HarnessOptions = {}): Promise<Harness> {
  const h = createHarness(options);
  await h.start();
  return h;
}
