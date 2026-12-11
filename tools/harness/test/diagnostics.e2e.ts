// The diagnostics tool in the built binary. A stand-in checker prints tsc-format output, so the case needs no TypeScript
// install; the real output formats are covered by packages/tools/tests.
import { dirname } from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { createSandbox, startMockModel } from '../src/index.ts';
import type { MockModel, Sandbox, Turn } from '../src/index.ts';

let model: MockModel | undefined;
let sandbox: Sandbox | undefined;

afterEach(async () => {
  await sandbox?.cleanup();
  await model?.close();
  sandbox = undefined;
  model = undefined;
});

const FAKE_TSC = `// Reports one error in every .ts file it is asked about, like tsc --pretty false.
console.log("src/a.ts(2,7): error TS2322: Type 'string' is not assignable to type 'number'.");
console.log("src/untouched.ts(1,1): error TS1005: ';' expected.");
process.exit(2);
`;

async function run(turns: ReadonlyArray<Turn>): Promise<Array<string>> {
  model = await startMockModel(turns);
  sandbox = await createSandbox({ model });
  await sandbox.write('tsconfig.json', '{}\n');
  await sandbox.write('fake-tsc.mjs', FAKE_TSC);
  await sandbox.write('src/untouched.ts', 'export {}\n');
  await sandbox.extensionsJson({
    tools: { diagnostics: { commands: { tsc: ['node', 'fake-tsc.mjs'] } } },
  });
  const result = await sandbox.print('go', {
    env: { PATH: `${dirname(process.execPath)}:/usr/bin:/bin` },
  });
  expect(result.code, result.stderr).toBe(0);
  return model.toolResults().map((r) => r.text);
}

describe('diagnostics tool (binary, print mode)', () => {
  it('is offered to the model', async () => {
    await run([{ text: 'Done.' }]);
    expect(model?.requests[0]?.tools).toContain('diagnostics');
  });

  it('reports errors only for the files the agent changed', async () => {
    const results = await run([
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
      { toolCalls: [{ name: 'diagnostics', arguments: {} }] },
      { text: 'Done.' },
    ]);
    const report = results[1] ?? '';
    expect(report).toContain(
      'diagnostics: 1 error, 0 warnings in 1 file (1 target file; ran tsc)',
    );
    expect(report).toContain('src/a.ts:2:7 error TS2322 (tsc)');
    expect(report).not.toContain('untouched');
  });

  it('checks explicit paths', async () => {
    const results = await run([
      {
        toolCalls: [
          { name: 'diagnostics', arguments: { paths: ['src/untouched.ts'] } },
        ],
      },
      { text: 'Done.' },
    ]);
    expect(results[0]).toContain('src/untouched.ts:1:1 error TS1005 (tsc)');
  });

  it('says when there is nothing to check', async () => {
    const results = await run([
      { toolCalls: [{ name: 'diagnostics', arguments: {} }] },
      { text: 'Done.' },
    ]);
    expect(results[0]).toContain('diagnostics: no target files');
  });
});
