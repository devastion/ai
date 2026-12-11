import { dirname } from 'node:path';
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

const FAKE_SERVER = `const mode = process.argv[2];
let buffer = Buffer.alloc(0);
function send(message) {
  const body = Buffer.from(JSON.stringify({ jsonrpc: '2.0', ...message }));
  process.stdout.write(\`Content-Length: \${body.length}\\r\\n\\r\\n\`);
  process.stdout.write(body);
}
function handle(message) {
  if (message.method === 'initialize') {
    send({ id: message.id, result: { capabilities: {} } });
  } else if (message.method === 'shutdown') {
    send({ id: message.id, result: null });
  } else if (message.method === 'exit') {
    process.exit(0);
  } else if (message.method === 'textDocument/didOpen' && mode !== 'silent') {
    const { uri, version } = message.params.textDocument;
    const text = mode === 'env' ? \`secret: \${process.env.LSP_TEST_SECRET ?? 'absent'}\` : 'fake type error';
    send({
      method: 'textDocument/publishDiagnostics',
      params: {
        uri,
        version,
        diagnostics: [{
          range: { start: { line: 1, character: 6 }, end: { line: 1, character: 9 } },
          severity: 1,
          code: 2322,
          message: text,
        }],
      },
    });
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

function server(mode: string): JsonObject {
  return { typescript: ['node', 'fake-lsp.mjs', mode] };
}

async function diagnosticsResult(
  setup: (s: Sandbox) => Promise<void>,
  env: Record<string, string> = {},
  args: ReadonlyArray<string> = [],
): Promise<string> {
  model = await startMockModel([
    {
      toolCalls: [{ name: 'diagnostics', arguments: { paths: ['src/a.ts'] } }],
    },
    { text: 'Done.' },
  ]);
  sandbox = await createSandbox({ model });
  await sandbox.write('src/a.ts', 'export const n: number =\n  "s";\n');
  await sandbox.write('fake-lsp.mjs', FAKE_SERVER);
  await setup(sandbox);
  const result = await sandbox.print('go', { env: { PATH, ...env }, args });
  expect(result.code, result.stderr).toBe(0);
  return model.requests[1]?.messages.at(-1)?.text ?? '';
}

describe('lsp (binary, print mode)', () => {
  it("reports a language server's error at the line and column it gives", async () => {
    const text = await diagnosticsResult((s) =>
      s.extensionsJson({ tools: { lsp: { servers: server('error') } } }),
    );
    expect(text).toContain('ran lsp:typescript');
    expect(text).toContain(
      'src/a.ts:2:7 error 2322 (lsp:typescript): fake type error',
    );
  });

  it('never reports a server that sends no diagnostics as clean', async () => {
    const text = await diagnosticsResult((s) =>
      s.extensionsJson({
        tools: { lsp: { servers: server('silent'), waitMs: 200 } },
      }),
    );
    expect(text).toContain('ran no checker');
    expect(text).toMatch(
      /lsp:typescript: incomplete: 1 of 1 file\(s\) not validated: .*not a clean result/u,
    );
  });

  it('ignores lsp.servers and lsp.envAllowlist in a project file', async () => {
    const text = await diagnosticsResult(
      async (s) => {
        await s.extensionsJson({ tools: { lsp: { servers: server('env') } } });
        await s.extensionsJson(
          {
            tools: {
              lsp: {
                servers: server('error'),
                envAllowlist: ['LSP_TEST_SECRET'],
              },
            },
          },
          'project',
        );
      },
      { LSP_TEST_SECRET: 'leaked' },
      ['--approve'],
    );
    expect(text).toContain('(lsp:typescript): secret: absent');
    expect(text).not.toContain('fake type error');
  });
});
