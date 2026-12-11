import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import notify from '../src/index.ts';

vi.mock('@devastion/config/extension', async () => {
  const { Value } = await import('typebox/value');
  return {
    defineExtensionConfig: (
      _pi: unknown,
      options: { schema: Parameters<typeof Value.Default>[0] },
    ) => ({ get: () => Value.Default(options.schema, {}) }),
  };
});

type InputHandler = (data: string) => { consume?: boolean } | undefined;

type Handler = (event: unknown, ctx: FakeCtx) => void;

interface FakeCtx {
  mode: 'tui' | 'print';
  hasUI: boolean;
  cwd: string;
  ui: { onTerminalInput(handler: InputHandler): () => void };
}

interface FakeApi {
  on(event: string, handler: Handler): void;
  events: {
    on(channel: string, handler: (data: unknown) => void): () => void;
  };
}

/** The fake implements the methods this extension calls; Pi's ExtensionAPI has many more. */
function asApi(fake: FakeApi): ExtensionAPI {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion, quality/no-chained-type-assertions -- a deliberately partial fake of Pi's API
  return fake as unknown as ExtensionAPI;
}

// oxlint-disable-next-line eslint/no-control-regex -- the sequence under test is made of control characters
const OSC_777 = /\u001b\]777;notify;([^\u0007]*)\u0007/gu;

/** Loads the extension against a fake API and a fake terminal; `run` drives its events. */
function session(
  ctx: Partial<FakeCtx>,
  run: (drive: {
    emit(event: string): void;
    blocked(payload: unknown): void;
    terminalInput(data: string): void;
  }) => void,
): Array<string> {
  const handlers = new Map<string, Handler>();
  const listeners = new Map<string, (data: unknown) => void>();
  let input: InputHandler | undefined;
  const fakeCtx: FakeCtx = {
    mode: 'tui',
    hasUI: true,
    cwd: '/work/project',
    ui: {
      onTerminalInput: (handler) => {
        input = handler;
        return () => {};
      },
    },
    ...ctx,
  };
  notify(
    asApi({
      on: (event, handler) => {
        handlers.set(event, handler);
      },
      events: {
        on: (channel, handler) => {
          listeners.set(channel, handler);
          return () => {};
        },
      },
    }),
  );
  const written: Array<string> = [];
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    written.push(String(chunk));
    return true;
  });
  handlers.get('session_start')?.({}, fakeCtx);
  run({
    emit: (event) => handlers.get(event)?.({}, fakeCtx),
    blocked: (payload) => listeners.get('user:blocked')?.(payload),
    terminalInput: (data) => input?.(data),
  });
  return written;
}

function notifications(written: Array<string>): Array<string> {
  return [...written.join('').matchAll(OSC_777)].map((match) => match[1] ?? '');
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('notify', () => {
  it('sends one OSC 777 sequence when the run ends', () => {
    const written = session({}, ({ emit }) => {
      emit('agent_settled');
    });
    expect(notifications(written)).toEqual([
      expect.stringMatching(/: project;finished$/u),
    ]);
  });

  it('sends one sequence with the summary on user:blocked', () => {
    const written = session({}, ({ blocked }) => {
      blocked({ source: 'safety-gate', summary: 'bash: removes files' });
    });
    expect(notifications(written)).toEqual([
      expect.stringMatching(/: project;needs approval: bash: removes files$/u),
    ]);
  });

  it('sends nothing while the terminal is focused and onlyWhenUnfocused is on', () => {
    const written = session({}, ({ emit, blocked, terminalInput }) => {
      terminalInput('\u001b[I');
      emit('agent_settled');
      blocked({ source: 'question', summary: 'Which?' });
    });
    expect(notifications(written)).toEqual([]);
  });

  it('sends nothing and writes nothing without a terminal UI', () => {
    const written = session(
      { mode: 'print', hasUI: false },
      ({ emit, blocked }) => {
        emit('agent_settled');
        blocked({ source: 'question', summary: 'Which?' });
      },
    );
    expect(written).toEqual([]);
  });
});
