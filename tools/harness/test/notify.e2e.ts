// The notify extension in the built binary: print mode has no terminal UI, so no escape sequence reaches stdout.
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

describe('notify (binary, print mode)', () => {
  it('writes no OSC or focus-reporting sequence to stdout', async () => {
    model = await startMockModel([{ text: 'Done.' }]);
    sandbox = await createSandbox({ model });
    const result = await sandbox.print('go');
    expect(result.code, result.stderr).toBe(0);
    expect(result.stdout).toContain('Done.');
    expect(result.stdout).not.toContain('\u001b]');
    expect(result.stdout).not.toContain('\u001b[?1004');
  });
});
