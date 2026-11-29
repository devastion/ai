/* oxlint-disable require-await, typescript/explicit-function-return-type, typescript/explicit-module-boundary-types -- the harness wires a whole fake session; its return type is inferred */
import { createFakePiCore, createUiRecord, recordingUi } from '@devastion/pi-lib/testing';

import { createEditSafety } from '../src/index.ts';
import { realFs } from '../src/tracker.ts';

function noop(): void {
  // no effect
}

export function createHarness(cwd: string, configPath = '/nonexistent/edit-safety.json') {
  const core = createFakePiCore();
  const ui = createUiRecord();
  createEditSafety(core.api, { fs: realFs, configPath: () => configPath });
  const ctx = { cwd, ui: recordingUi(ui) };
  let counter = 0;

  async function result(toolName: string, input: Record<string, unknown>, isError = false) {
    counter += 1;
    await core.emit(
      'tool_result',
      { type: 'tool_result', toolName, toolCallId: `c${String(counter)}`, input, content: [], isError },
      ctx,
    );
  }

  async function call(toolName: string, input: Record<string, unknown>) {
    counter += 1;
    const reply = (await core.emit(
      'tool_call',
      { type: 'tool_call', toolName, toolCallId: `c${String(counter)}`, input },
      ctx,
    )) as { block?: boolean; reason?: string } | undefined;
    return reply;
  }

  return {
    core,
    ctx,
    notifications: ui.notifications,
    start: async () => core.emit('session_start', { type: 'session_start' }, ctx),
    read: async (path: string) => result('read', { path }),
    afterEdit: async (path: string) => result('edit', { path, edits: [] }),
    afterWrite: async (path: string) => result('write', { path, content: '' }),
    /** A bash call: `tool_call`, the effect of the command, then `tool_result`. */
    bash: async (command: string, effect: () => void = noop, isError = false) => {
      const id = `bash${String(counter)}`;
      counter += 1;
      await core.emit('tool_call', { type: 'tool_call', toolName: 'bash', toolCallId: id, input: { command } }, ctx);
      effect();
      await core.emit(
        'tool_result',
        { type: 'tool_result', toolName: 'bash', toolCallId: id, input: { command }, content: [], isError },
        ctx,
      );
    },
    edit: async (path: string) => call('edit', { path, edits: [{ oldText: 'a', newText: 'b' }] }),
    write: async (path: string) => call('write', { path, content: 'x' }),
    command: async (args: string) => core.command('edit-safety', args, ctx),
  };
}
