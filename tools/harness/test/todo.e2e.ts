// The todo list in the built binary: what one run adds is still there when the session is resumed.
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { createSandbox, startMockModel } from '../src/index.ts';
import type { MockModel, Sandbox } from '../src/index.ts';

let model: MockModel | undefined;
let sandbox: Sandbox | undefined;

afterEach(async () => {
  await sandbox?.cleanup();
  await model?.close();
  sandbox = undefined;
  model = undefined;
});

describe('todo tool (binary, print mode)', () => {
  it('keeps the list after resuming the session', async () => {
    model = await startMockModel([
      {
        toolCalls: [
          { name: 'todo', arguments: { action: 'add', text: 'Ship it' } },
        ],
      },
      { text: 'Added.' },
      { toolCalls: [{ name: 'todo', arguments: { action: 'list' } }] },
      { text: 'Listed.' },
    ]);
    sandbox = await createSandbox({ model });

    const first = await sandbox.print('plan the work');
    expect(first.code, first.stderr).toBe(0);
    const added = model.toolResults().at(-1)?.text ?? '';
    expect(added).toContain('todo: 1 open, 0 done (1 total)');

    const second = await sandbox.print('what is left?', {
      args: ['--continue'],
    });
    expect(second.code, second.stderr).toBe(0);
    const listed = model.toolResults().at(-1)?.text ?? '';
    expect(listed).toBe('todo: 1 open, 0 done (1 total)\n[ ] #1: Ship it');
  });
});
