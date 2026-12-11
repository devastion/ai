import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { describe, expect, it } from 'vite-plus/test';
import { registerTerminal } from '../src/terminal/index.ts';
import type { Tmux } from '../src/terminal/manager.ts';

interface Params {
  action: string;
  slug?: string;
  id?: string;
  keys?: Array<string>;
}

interface Tool {
  execute: (
    id: string,
    params: Params,
    signal: AbortSignal | undefined,
    onUpdate: undefined,
    ctx: { cwd: string },
  ) => Promise<{ content: Array<{ type: string; text: string }> }>;
}

function asApi(fake: {
  on: () => undefined;
  registerTool: (tool: Tool) => void;
}): ExtensionAPI {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion, quality/no-chained-type-assertions -- a deliberately partial fake of Pi's API
  return fake as unknown as ExtensionAPI;
}

const options = {
  enabled: true,
  waitTimeoutSeconds: 15,
  maxWaitSeconds: 120,
  readLines: 200,
  maxReadLines: 1000,
  width: 80,
  height: 24,
};

function setup() {
  const calls: Array<ReadonlyArray<string>> = [];
  const tmux: Tmux = {
    run: (args) => {
      calls.push(args);
      return Promise.resolve({ code: 0, stdout: '', stderr: '' });
    },
    runSync: (args) => {
      calls.push(args);
    },
  };
  let tool: Tool | undefined;
  const pi = asApi({
    on: () => undefined,
    registerTool: (registered) => {
      tool = registered;
    },
  });
  registerTerminal(pi, () => options, tmux);
  if (tool === undefined) {
    throw new Error('terminal tool not registered');
  }
  return { tool, calls };
}

const call = (tool: Tool, params: Params) =>
  tool.execute('t', params, undefined, undefined, { cwd: '/w' });

describe('terminal tool keys', () => {
  it('presses key names after --', async () => {
    const { tool, calls } = setup();
    await call(tool, { action: 'start', slug: 'sh' });
    await call(tool, { action: 'keys', id: 'sh-1', keys: ['C-c', 'Enter'] });
    expect(calls.at(-1)?.slice(-3)).toEqual(['--', 'C-c', 'Enter']);
  });

  it('refuses text and flags, pointing to send', async () => {
    const { tool, calls } = setup();
    await call(tool, { action: 'start', slug: 'sh' });
    const before = calls.length;
    await expect(
      call(tool, { action: 'keys', id: 'sh-1', keys: ['rm -rf x', 'Enter'] }),
    ).rejects.toThrow(/not "rm -rf x".*action "send" and input/);
    await expect(
      call(tool, { action: 'keys', id: 'sh-1', keys: ['-X'] }),
    ).rejects.toThrow(/not "-X"/);
    expect(calls.length).toBe(before);
  });
});
