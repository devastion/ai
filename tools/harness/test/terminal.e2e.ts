import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { createSandbox, findTmux, startMockModel } from '../src/index.ts';
import type { MockModel, Sandbox, ToolCall, Turn } from '../src/index.ts';

const tmux = findTmux();

let model: MockModel | undefined;
let sandbox: Sandbox | undefined;

afterEach(async () => {
  await sandbox?.cleanup();
  await model?.close();
  sandbox = undefined;
  model = undefined;
});

function pathWith(dirs: ReadonlyArray<string>): string {
  return [...new Set([...dirs, '/usr/bin', '/bin'])].join(':');
}

const WITH_TMUX = pathWith([dirname(process.execPath), dirname(tmux ?? '/')]);

async function run(
  turns: ReadonlyArray<Turn>,
  path = WITH_TMUX,
): Promise<Array<string>> {
  model = await startMockModel(turns);
  sandbox = await createSandbox({ model });
  await sandbox.write('victim/keep.txt', 'still here\n');
  const result = await sandbox.print('go', {
    args: ['--approve'],
    env: { PATH: path },
  });
  expect(result.code, result.stderr).toBe(0);
  return model.toolResults().map((r) => r.text);
}

function socketOf(text: string | undefined): string {
  const socket = /tmux -L (\S+) attach/.exec(text ?? '')?.[1];
  expect(socket, text).toBeDefined();
  return socket ?? '';
}

function serverRuns(socket: string): boolean {
  return (
    spawnSync(tmux ?? 'tmux', ['-L', socket, 'list-sessions'], {
      env: { PATH: WITH_TMUX },
      stdio: 'ignore',
    }).status === 0
  );
}

function socketFile(socket: string): string {
  const uid = process.getuid?.() ?? 0;
  return `/tmp/tmux-${uid}/${socket}`;
}

function call(args: ToolCall['arguments']): Turn {
  return {
    toolCalls: [{ name: 'terminal', arguments: args } satisfies ToolCall],
  };
}

describe.skipIf(tmux === undefined)(
  'terminal tool (binary, print mode)',
  () => {
    it('is offered only when tmux is on PATH', async () => {
      await run([{ text: 'Done.' }]);
      expect(model?.requests[0]?.tools).toContain('terminal');
      await sandbox?.cleanup();
      await model?.close();
      await run([{ text: 'Done.' }], pathWith([dirname(process.execPath)]));
      expect(model?.requests[0]?.tools).not.toContain('terminal');
    });

    it('types into a program, waits for its output, and ends the server with the session', async () => {
      const results = await run([
        call({ action: 'start', slug: 'cat', input: 'cat' }),
        call({ action: 'send', id: 'cat-1', input: 'hello', enter: true }),
        call({
          action: 'wait',
          id: 'cat-1',
          pattern: String.raw`hello\nhello`,
          timeout: 10,
        }),
        call({ action: 'list' }),
        call({ action: 'stop', id: 'cat-1' }),
        call({ action: 'start', slug: 'sh', input: 'sh' }),
        { text: 'Done.' },
      ]);
      expect(results[0]).toContain('terminal cat-1 started: cat');
      expect(results[0]).toContain('attach -t =cat-1:');
      expect(results[1]).toBe('cat-1: sent 5 characters and Enter');
      expect(results[2]).toContain('cat-1: pattern found, running cat');
      expect(results[3]).toContain('cat-1 running cat');
      expect(results[4]).toBe('cat-1 stopped: running cat');
      expect(results[5]).toContain('terminal sh-2 started: sh');
      const socket = socketOf(results[5]);
      expect(serverRuns(socket)).toBe(false);
      expect(existsSync(socketFile(socket))).toBe(false);
    });

    it('keeps the last screen of a program that exits', async () => {
      const results = await run([
        call({ action: 'start', slug: 'echo', input: 'echo bye; exit 3' }),
        call({ action: 'wait', id: 'echo-1', pattern: 'bye', fixed: true }),
        { text: 'Done.' },
      ]);
      expect(results[1]).toMatch(/echo-1: pattern found, exited \(code 3\)/);
      expect(results[1]).toContain('bye');
    });

    it('blocks text the safety gate blocks for bash', async () => {
      const results = await run([
        call({ action: 'start', slug: 'sh', input: 'sh' }),
        call({
          action: 'send',
          id: 'sh-1',
          input: 'rm -rf victim',
          enter: true,
        }),
        { text: 'Done.' },
      ]);
      expect(results[1]).toContain('Blocked by the safety gate');
      expect(results[1]).toContain('rule rm-recursive');
      expect(existsSync(`${sandbox?.project}/victim/keep.txt`)).toBe(true);
    });
  },
);
