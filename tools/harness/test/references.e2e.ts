import { mkdir, symlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { createSandbox, ROOT, startMockModel } from '../src/index.ts';
import type { MockModel, Sandbox, Turn } from '../src/index.ts';

let model: MockModel | undefined;
let sandbox: Sandbox | undefined;

afterEach(async () => {
  await sandbox?.cleanup();
  await model?.close();
  sandbox = undefined;
  model = undefined;
});

async function run(
  turns: ReadonlyArray<Turn>,
  options: { typescript: boolean } = { typescript: true },
): Promise<Array<string>> {
  model = await startMockModel(turns);
  sandbox = await createSandbox({ model });
  await sandbox.write(
    'tsconfig.json',
    JSON.stringify({
      compilerOptions: {
        strict: true,
        noEmit: true,
        module: 'nodenext',
        allowImportingTsExtensions: true,
      },
      include: ['src'],
    }),
  );
  await sandbox.write(
    'src/cart.ts',
    'export function total(prices: Array<number>): number {\n  return prices.reduce((a, b) => a + b, 0);\n}\n',
  );
  await sandbox.write(
    'src/checkout.ts',
    "import { total } from './cart.ts';\n\nexport const due = (): number => total([1, 2]);\n",
  );
  await sandbox.write(
    'src/other.ts',
    'export function report(): number {\n  const total = 3;\n  return total;\n}\n',
  );
  if (options.typescript) {
    await mkdir(join(sandbox.project, 'node_modules'), { recursive: true });
    await symlink(
      join(ROOT, 'node_modules/typescript'),
      join(sandbox.project, 'node_modules/typescript'),
    );
  }
  const result = await sandbox.print('go', {
    env: { PATH: `${dirname(process.execPath)}:/usr/bin:/bin` },
  });
  expect(result.code, result.stderr).toBe(0);
  return model.toolResults().map((r) => r.text);
}

describe('references tool (binary, print mode)', () => {
  it('lists the definition and references across files, not a shadowing local', async () => {
    const results = await run([
      {
        toolCalls: [
          {
            name: 'references',
            arguments: { path: 'src/cart.ts', symbol: 'total' },
          },
        ],
      },
      { text: 'Done.' },
    ]);
    expect(model?.requests[0]?.tools).toContain('references');
    expect(results[0]).toBe(
      [
        'references: total (function defined at src/cart.ts:1): 3 references in 2 files (searched tsconfig.json, 3 files)',
        'src/cart.ts',
        '  L1:17 [definition] export function total(prices: Array<number>): number {',
        'src/checkout.ts',
        "  L1:10 [import] import { total } from './cart.ts';",
        '  L3:34 export const due = (): number => total([1, 2]);',
      ].join('\n'),
    );
  });

  it('is not offered when the project has no typescript', async () => {
    await run([{ text: 'Done.' }], { typescript: false });
    expect(model?.requests[0]?.tools).not.toContain('references');
  });
});
