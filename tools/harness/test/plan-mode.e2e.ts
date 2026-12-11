// Plan mode in the built binary: with --plan (print mode has no /plan) a scripted write call is refused and nothing is
// written.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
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

describe('plan mode (binary, print mode)', () => {
  it('refuses a write call and leaves the file unwritten', async () => {
    model = await startMockModel([
      {
        toolCalls: [
          {
            name: 'write',
            arguments: { path: 'planned.txt', content: 'changed' },
          },
        ],
      },
      { text: 'Done.' },
    ]);
    sandbox = await createSandbox({ model });
    const result = await sandbox.print('go', { args: ['--plan'] });
    expect(result.code, result.stderr).toBe(0);

    expect(model.requests[0]?.tools).toContain('read');
    expect(model.requests[0]?.tools).not.toContain('write');
    expect(model.requests[0]?.tools).not.toContain('edit');
    const [refusal] = model.toolResults();
    expect(refusal?.text).toMatch(/write/i);
    expect(existsSync(join(sandbox.project, 'planned.txt'))).toBe(false);
  });

  it('refuses a shell command that is not read-only, and runs one that is', async () => {
    model = await startMockModel([
      {
        toolCalls: [{ name: 'bash', arguments: { command: 'touch made.txt' } }],
      },
      {
        toolCalls: [
          { name: 'bash', arguments: { command: 'echo investigated' } },
        ],
      },
      { text: 'Done.' },
    ]);
    sandbox = await createSandbox({ model });
    const result = await sandbox.print('go', { args: ['--plan'] });
    expect(result.code, result.stderr).toBe(0);

    const [refused, ran] = model.toolResults();
    expect(refused?.text).toContain('read-only allowlist');
    expect(ran?.text).toContain('investigated');
    expect(existsSync(join(sandbox.project, 'made.txt'))).toBe(false);
  });

  it('offers write again without --plan', async () => {
    model = await startMockModel([{ text: 'Done.' }]);
    sandbox = await createSandbox({ model });
    const result = await sandbox.print('go');
    expect(result.code, result.stderr).toBe(0);
    expect(model.requests[0]?.tools).toContain('write');
  });
});
