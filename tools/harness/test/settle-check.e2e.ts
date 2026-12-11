import { dirname } from 'node:path';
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

const FAKE_TSC = `import { readFileSync } from 'node:fs';
if (readFileSync('src/a.ts', 'utf8').includes('"s"')) {
  console.log("src/a.ts(2,7): error TS2322: Type 'string' is not assignable to type 'number'.");
  process.exit(2);
}
`;

describe('settle check (binary, print mode)', () => {
  it('sends a type error from an edit back to the model, which fixes it before settling', async () => {
    model = await startMockModel([
      {
        toolCalls: [
          {
            name: 'write',
            arguments: {
              path: 'src/a.ts',
              content: 'export const n: number =\n  "s";\n',
            },
          },
        ],
      },
      { text: 'Done.' },
      {
        toolCalls: [
          {
            name: 'write',
            arguments: {
              path: 'src/a.ts',
              content: 'export const n: number =\n  1;\n',
            },
          },
        ],
      },
      { text: 'Fixed.' },
    ]);
    sandbox = await createSandbox({ model });
    await sandbox.write('tsconfig.json', '{}\n');
    await sandbox.write('fake-tsc.mjs', FAKE_TSC);
    await sandbox.extensionsJson({
      tools: { diagnostics: { commands: { tsc: ['node', 'fake-tsc.mjs'] } } },
    });
    const result = await sandbox.print('go', {
      env: { PATH: `${dirname(process.execPath)}:/usr/bin:/bin` },
    });
    expect(result.code, result.stderr).toBe(0);
    expect(model.requests).toHaveLength(4);
    const feedback = model.requests[2]?.messages.at(-1)?.text ?? '';
    expect(feedback).toContain('Settle check 1 of 3');
    expect(feedback).toContain('src/a.ts:2:7 error TS2322 (tsc)');
    expect(model.requests[3]?.messages.at(-1)?.text).not.toContain(
      'Settle check',
    );
  });
});
