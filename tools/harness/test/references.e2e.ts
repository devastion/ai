import { dirname } from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { createSandbox, startMockModel } from '../src/index.ts';
import type { JsonObject, MockModel, Sandbox, Turn } from '../src/index.ts';

let model: MockModel | undefined;
let sandbox: Sandbox | undefined;

afterEach(async () => {
  await sandbox?.cleanup();
  await model?.close();
  sandbox = undefined;
  model = undefined;
});

const FAKE_SERVER = `const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const { fileURLToPath, pathToFileURL } = require('node:url');
let root = '';
let buffer = Buffer.alloc(0);
function send(message) {
  const body = Buffer.from(JSON.stringify({ jsonrpc: '2.0', ...message }));
  process.stdout.write(\`Content-Length: \${body.length}\\r\\n\\r\\n\`);
  process.stdout.write(body);
}
function occurrences(file) {
  const lines = readFileSync(file, 'utf8').split('\\n');
  return lines.flatMap((text, line) => {
    const found = /(?<![\\w$])total(?![\\w$])/.exec(text);
    return found === null ? [] : [{ line, character: found.index, text }];
  });
}
function range(hit) {
  return {
    start: { line: hit.line, character: hit.character },
    end: { line: hit.line, character: hit.character + 5 },
  };
}
function files() {
  return readdirSync(join(root, 'src')).sort().map((name) => join(root, 'src', name));
}
function handle(message) {
  const file = message.params?.textDocument
    ? fileURLToPath(message.params.textDocument.uri)
    : '';
  if (message.method === 'initialize') {
    root = fileURLToPath(message.params.rootUri);
    send({ id: message.id, result: { capabilities: {} } });
  } else if (message.method === 'textDocument/documentSymbol') {
    const cart = file.endsWith('cart.ts');
    send({
      id: message.id,
      result: cart
        ? [{
            name: 'total',
            kind: 12,
            range: { start: { line: 0, character: 0 }, end: { line: 2, character: 1 } },
          }]
        : [],
    });
  } else if (message.method === 'textDocument/definition') {
    const cart = join(root, 'src/cart.ts');
    const [hit] = occurrences(cart);
    send({
      id: message.id,
      result: [{ uri: pathToFileURL(cart).href, range: range(hit) }],
    });
  } else if (message.method === 'textDocument/references') {
    send({
      id: message.id,
      result: files().flatMap((path) =>
        occurrences(path).map((hit) => ({
          uri: pathToFileURL(path).href,
          range: range(hit),
        })),
      ),
    });
  } else if (message.method === 'textDocument/documentHighlight') {
    send({
      id: message.id,
      result: occurrences(file).map((hit) => ({
        range: range(hit),
        kind: /^\\s*total\\s*=/.test(hit.text) ? 3 : 2,
      })),
    });
  } else if (message.method === 'shutdown') {
    send({ id: message.id, result: null });
  } else if (message.method === 'exit') {
    process.exit(0);
  }
}
process.stdin.on('data', (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  for (;;) {
    const end = buffer.indexOf('\\r\\n\\r\\n');
    if (end === -1) return;
    const length = Number(/Content-Length: (\\d+)/i.exec(buffer.subarray(0, end).toString())[1]);
    if (buffer.length < end + 4 + length) return;
    handle(JSON.parse(buffer.subarray(end + 4, end + 4 + length).toString()));
    buffer = buffer.subarray(end + 4 + length);
  }
});
`;

const PATH = `${dirname(process.execPath)}:/usr/bin:/bin`;

function lsp(options: JsonObject): JsonObject {
  return { tools: { lsp: options } };
}

async function run(
  turns: ReadonlyArray<Turn>,
  config: JsonObject = lsp({
    servers: { typescript: ['node', 'fake-lsp.cjs'] },
  }),
): Promise<Array<string>> {
  model = await startMockModel(turns);
  sandbox = await createSandbox({ model });
  await sandbox.write('tsconfig.json', '{}');
  await sandbox.write(
    'src/cart.ts',
    'export function total(prices: Array<number>): number {\n  return prices.length;\n}\n',
  );
  await sandbox.write(
    'src/checkout.ts',
    "import { total } from './cart.ts';\n\nexport const due = (): number => total([1, 2]);\ntotal = 1;\n",
  );
  await sandbox.write('fake-lsp.cjs', FAKE_SERVER);
  await sandbox.extensionsJson(config);
  const result = await sandbox.print('go', { env: { PATH } });
  expect(result.code, result.stderr).toBe(0);
  return model.toolResults().map((r) => r.text);
}

function call(args: JsonObject): Turn {
  return { toolCalls: [{ name: 'references', arguments: args }] };
}

describe('references tool (binary, print mode)', () => {
  it('lists the definition and references grouped by file, with import and write marks', async () => {
    const [text] = await run([
      call({ path: 'src/cart.ts', symbol: 'total' }),
      { text: 'Done.' },
    ]);
    expect(model?.requests[0]?.tools).toContain('references');
    const lines = text?.split('\n') ?? [];
    expect(lines[0]).toMatch(
      /^references: total \(function defined at src\/cart\.ts:1\): 4 references in 2 files \(searched typescript language server, workspace /u,
    );
    expect(lines.slice(1)).toEqual([
      'src/cart.ts',
      '  L1:17 [definition] export function total(prices: Array<number>): number {',
      'src/checkout.ts',
      "  L1:10 [import] import { total } from './cart.ts';",
      '  L3:34 export const due = (): number => total([1, 2]);',
      '  L4:1 [write] total = 1;',
    ]);
  });

  it('refuses a name that is not on the given line and lists where it is', async () => {
    const [text] = await run([
      call({ path: 'src/checkout.ts', symbol: 'total', line: 2 }),
      { text: 'Done.' },
    ]);
    expect(text).toContain(
      'references: total does not appear on line 2; it appears on lines 1, 3, 4',
    );
  });

  it('is not offered when lsp is disabled', async () => {
    await run([{ text: 'Done.' }], lsp({ enabled: false }));
    expect(model?.requests[0]?.tools).not.toContain('references');
  });
});
