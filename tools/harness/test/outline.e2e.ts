// The outline tool in the built binary, which runs the project's own node and typescript. The fixture project links
// this repo's typescript as its node_modules/typescript.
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

const SOURCE = `export function greet(name: string): string {
  return 'Hello, ' + name;
}

export class Counter {
  increment(): number {
    return 1;
  }
}
`;

async function run(
  turns: ReadonlyArray<Turn>,
  options: { typescript: boolean } = { typescript: true },
): Promise<Array<string>> {
  model = await startMockModel(turns);
  sandbox = await createSandbox({ model });
  await sandbox.write('src/greet.ts', SOURCE);
  await sandbox.write('src/other.ts', 'export const answer = 42;\n');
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

describe('outline tool (binary, print mode)', () => {
  it('lists the functions of a TS file with line ranges', async () => {
    const results = await run([
      { toolCalls: [{ name: 'outline', arguments: { path: 'src/greet.ts' } }] },
      { text: 'Done.' },
    ]);
    expect(model?.requests[0]?.tools).toContain('outline');
    expect(results[0]).toBe(
      [
        'outline: src/greet.ts: 3 symbols (2 exported)',
        'L1-3 export function greet',
        'L5-9 export class Counter',
        '  L6-8 method increment',
      ].join('\n'),
    );
  });

  it('summarises a directory', async () => {
    const results = await run([
      { toolCalls: [{ name: 'outline', arguments: { path: 'src' } }] },
      { text: 'Done.' },
    ]);
    expect(results[0]).toBe(
      [
        'outline: src/: 2 files, 4 symbols',
        'src/greet.ts: 3 symbols; exports: greet, Counter',
        'src/other.ts: 1 symbol; exports: answer',
      ].join('\n'),
    );
  });

  it('is not offered when the project has no typescript', async () => {
    await run([{ text: 'Done.' }], { typescript: false });
    expect(model?.requests[0]?.tools).not.toContain('outline');
  });
});
