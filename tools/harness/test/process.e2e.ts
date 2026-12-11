import { existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { createSandbox, startMockModel } from '../src/index.ts';
import type { MockModel, Sandbox, ToolCall, Turn } from '../src/index.ts';

let model: MockModel | undefined;
let sandbox: Sandbox | undefined;

afterEach(async () => {
  await sandbox?.cleanup();
  await model?.close();
  sandbox = undefined;
  model = undefined;
});

const FAKE_SERVER = `import { writeFileSync } from 'node:fs';
console.log('fake server listening on http://localhost:4321');
writeFileSync('server.pid', String(process.pid));
setInterval(() => undefined, 1000);
`;

const WAIT_FOR_BANNER =
  'until [ -s server.pid ]; do sleep 0.1; done; sleep 0.3';

async function run(turns: ReadonlyArray<Turn>): Promise<Array<string>> {
  model = await startMockModel(turns);
  sandbox = await createSandbox({ model });
  await sandbox.write('server.mjs', FAKE_SERVER);
  await sandbox.write('victim/keep.txt', 'still here\n');
  const result = await sandbox.print('go', {
    args: ['--approve'],
    env: { PATH: `${dirname(process.execPath)}:/usr/bin:/bin` },
  });
  expect(result.code, result.stderr).toBe(0);
  return model.toolResults().map((r) => r.text);
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function pidOf(sandboxed: Sandbox): Promise<number> {
  return Number((await sandboxed.read('server.pid')).trim());
}

async function gone(pid: number): Promise<boolean> {
  for (let i = 0; i < 50; i += 1) {
    if (!alive(pid)) {
      return true;
    }
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 100);
    });
  }
  return false;
}

const start: ToolCall = {
  name: 'process',
  arguments: { action: 'start', command: 'node server.mjs' },
};
const wait: ToolCall = {
  name: 'bash',
  arguments: { command: WAIT_FOR_BANNER },
};

describe('process tool (binary, print mode)', () => {
  it('is offered to the model', async () => {
    await run([{ text: 'Done.' }]);
    expect(model?.requests[0]?.tools).toContain('process');
  });

  it('starts a server, reads its banner, and kills it when the session ends', async () => {
    const results = await run([
      { toolCalls: [start] },
      { toolCalls: [wait] },
      {
        toolCalls: [{ name: 'process', arguments: { action: 'read', id: 1 } }],
      },
      { toolCalls: [{ name: 'process', arguments: { action: 'list' } }] },
      { text: 'Done.' },
    ]);
    expect(results[0]).toContain('process 1 started');
    expect(results[2]).toContain('process 1: running');
    expect(results[2]).toContain(
      'fake server listening on http://localhost:4321',
    );
    expect(results[3]).toContain('process: 1 running, 0 finished');
    const pid = await pidOf(sandbox!);
    expect(await gone(pid), `server ${pid} outlived the session`).toBe(true);
  });

  it('waits on start until the banner matches waitFor, without polling', async () => {
    const results = await run([
      {
        toolCalls: [
          {
            name: 'process',
            arguments: {
              action: 'start',
              command: 'sleep 0.5; node server.mjs',
              waitFor: 'listening on',
              timeoutSeconds: 20,
            },
          },
        ],
      },
      {
        toolCalls: [
          {
            name: 'process',
            arguments: {
              action: 'read',
              id: 1,
              waitFor: 'never printed',
              timeoutSeconds: 1,
            },
          },
        ],
      },
      { text: 'Done.' },
    ]);
    expect(results[0]).toContain('process 1 started');
    expect(results[0]).toContain(
      'waitFor /listening on/ matched line 1: fake server listening on http://localhost:4321',
    );
    expect(results[1]).toContain(
      'waitFor /never printed/: no line matched within 1s; the process keeps running',
    );
    expect(await gone(await pidOf(sandbox!))).toBe(true);
  });

  it('stops a process on request', async () => {
    const results = await run([
      { toolCalls: [start] },
      { toolCalls: [wait] },
      {
        toolCalls: [{ name: 'process', arguments: { action: 'stop', id: 1 } }],
      },
      { toolCalls: [{ name: 'process', arguments: { action: 'list' } }] },
      { text: 'Done.' },
    ]);
    expect(results[2]).toMatch(/^process 1 stopped: stopped \(/);
    expect(results[3]).toContain('process: 0 running, 1 finished');
    expect(await gone(await pidOf(sandbox!))).toBe(true);
  });

  it('blocks a start the safety gate blocks for bash', async () => {
    const results = await run([
      {
        toolCalls: [
          {
            name: 'process',
            arguments: { action: 'start', command: 'rm -rf victim' },
          },
        ],
      },
      { text: 'Done.' },
    ]);
    expect(results[0]).toContain('Blocked by the safety gate');
    expect(results[0]).toContain('rule rm-recursive');
    expect(existsSync(`${sandbox?.project}/victim/keep.txt`)).toBe(true);
  });
});
