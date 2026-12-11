import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vite-plus/test';
import { buildPayload, handleScript } from '../src/payload.ts';
import type { PayloadContext } from '../src/payload.ts';

const BASE: PayloadContext = {
  id: '42:session',
  cwd: '/work/project',
  pid: 42,
  env: {},
  tmuxBin: '/usr/bin/tmux',
};

describe('buildPayload', () => {
  it('leaves out the tmux fields outside tmux', () => {
    expect(buildPayload(BASE, 'working', 1)).toEqual({
      id: '42:session',
      state: 'working',
      cwd: '/work/project',
      pid: 42,
      at: 1,
    });
  });

  it('adds the pane, the socket from $TMUX and the tmux binary inside tmux', () => {
    const payload = buildPayload(
      {
        ...BASE,
        env: { TMUX: '/tmp/tmux-501/default,123,0', TMUX_PANE: '%7' },
      },
      'waiting',
      1,
    );
    expect(payload).toMatchObject({
      tmuxPane: '%7',
      tmuxSocket: '/tmp/tmux-501/default',
      tmuxBin: '/usr/bin/tmux',
    });
  });
});

describe('handleScript', () => {
  it('hands the Spoon a path with quotes, backslashes and line breaks unchanged', () => {
    const cwd = String.raw`/work/it's "quoted"\ ${'`'}x${'`'}` + '\n\u2028end';
    const payload = buildPayload({ ...BASE, cwd }, 'done', 1);
    const received: Array<unknown> = [];
    runInNewContext(handleScript(payload), {
      hs: {
        spoons: { Pi: { handle: (value: unknown) => received.push(value) } },
      },
    });
    expect(received).toEqual([payload]);
  });

  it('does nothing when the Spoon is not loaded', () => {
    const script = handleScript(buildPayload(BASE, 'idle', 1));
    expect(() => {
      runInNewContext(script, { hs: { spoons: {} } });
    }).not.toThrow();
  });
});
