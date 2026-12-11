import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function bigPng(size: number): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.alloc(1 + size * 3, 0x7f);
  row[0] = 0;
  const raw = Buffer.concat(Array.from({ length: size }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { createSandbox, startMockModel } from '../src/index.ts';
import type { JsonObject, MockModel, Sandbox } from '../src/index.ts';

let model: MockModel | undefined;
let sandbox: Sandbox | undefined;

afterEach(async () => {
  await sandbox?.cleanup();
  await model?.close();
  sandbox = undefined;
  model = undefined;
});

async function call(
  name: string,
  args: JsonObject,
  setup?: (box: Sandbox) => void,
  extra: ReadonlyArray<string> = [],
): Promise<string> {
  model = await startMockModel([
    { toolCalls: [{ name, arguments: args }] },
    { text: 'Done.' },
  ]);
  sandbox = await createSandbox({ model });
  setup?.(sandbox);
  const result = await sandbox.print('go', { args: extra });
  expect(result.code, result.stderr).toBe(0);
  return model.toolResults().at(-1)?.text ?? '';
}

describe('sea smoke', () => {
  it('fff find', async () => {
    const text = await call('find', { pattern: 'needle' }, (box) => {
      writeFileSync(join(box.project, 'needle-file.txt'), 'hay\n');
    });
    expect(text).toContain('needle-file.txt');
  });

  it('fff grep', async () => {
    const text = await call('grep', { pattern: 'haystack' }, (box) => {
      writeFileSync(join(box.project, 'g.txt'), 'a haystack line\n');
    });
    expect(text).toContain('g.txt');
  });

  it('codemode (quickjs + worker)', async () => {
    const text = await call('codemode', { code: 'return 6 * 7;' }, undefined, [
      '--tools',
      'codemode,bash',
    ]);
    expect(text).toContain('42');
  });

  it('context-mode ctx_execute', async () => {
    const text = await call('ctx_execute', {
      language: 'shell',
      code: 'echo ctx-$((40 + 2))',
    });
    expect(text).toContain('ctx-42');
  });

  it('read a large image (resize worker)', async () => {
    const text = await call('read', { path: 'big.png' }, (box) => {
      writeFileSync(join(box.project, 'big.png'), bigPng(3000));
    });
    expect(text).not.toContain('rror');
  });

  it('loads a user TypeScript extension (jiti)', async () => {
    const text = await call('hello_ts', {}, (box) => {
      const dir = join(box.configDir, 'extensions');
      mkdirSync(dir, { recursive: true });
      writeFileSync(
        join(dir, 'hello.ts'),
        `import { Type } from 'typebox';
type Ctx = { registerTool: (tool: unknown) => void };
export default function (pi: Ctx): void {
  const greeting: string = 'hello from ts';
  pi.registerTool({
    name: 'hello_ts',
    label: 'hello',
    description: 'say hello',
    parameters: Type.Object({}),
    async execute() {
      return { content: [{ type: 'text', text: greeting }], details: {} };
    },
  });
}
`,
      );
    });
    expect(text).toBe('hello from ts');
  });
});
