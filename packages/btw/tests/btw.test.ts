import { describe, expect, it, vi } from 'vite-plus/test';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import btw from '../src/index.ts';
import { ENTRY, RESET } from '../src/thread.ts';

const chatView = vi.hoisted(() => vi.fn());

vi.mock('@devastion/config/extension', () => ({
  defineExtensionConfig: () => ({
    get: () => ({ enabled: true }),
  }),
}));

vi.mock('@devastion/ui/views', () => ({ chatView }));

interface PanelAsk {
  question: string;
  stop?: boolean;
}

interface Scripted {
  deltas?: Array<string>;
  hang?: boolean;
  stopReason?: 'stop' | 'error';
  errorMessage?: string;
  usage?: unknown;
}

interface PanelOptions {
  turns: ReadonlyArray<unknown>;
  initialQuestion?: string | undefined;
  signal?: AbortSignal | undefined;
  ask: (
    question: string,
    reply: {
      append(delta: string): void;
      finish(error?: string): void;
    },
    signal: AbortSignal,
  ) => void;
}

interface Request {
  systemPrompt: string | undefined;
  messages: Array<{ role: string; content: unknown }>;
}

const USAGE = {
  input: 3,
  output: 4,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 7,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

const tick = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });

function setup(streams: Array<Scripted> = []) {
  const handlers = new Map<string, () => void>();
  const commands = new Map<
    string,
    (args: string, ctx: unknown) => Promise<void>
  >();
  const entries: Array<{
    type: string;
    id: string;
    parentId: string | null;
    timestamp: string;
    customType?: string;
    data?: unknown;
    message?: unknown;
  }> = [
    {
      type: 'message',
      id: 'm1',
      parentId: null,
      timestamp: '',
      message: { role: 'user', content: 'Refactor the parser', timestamp: 0 },
    },
  ];
  const requests: Array<Request> = [];
  const shown: Array<string> = [];
  const finished: Array<string | undefined> = [];
  const appendUsage = vi.fn();
  const sendUserMessage = vi.fn();
  const notify = vi.fn();
  let idle = true;

  const pi = {
    registerCommand: (
      name: string,
      definition: { handler: (args: string, ctx: unknown) => Promise<void> },
    ) => {
      commands.set(name, definition.handler);
    },
    on: (event: string, handler: () => void) => {
      handlers.set(event, handler);
    },
    appendEntry: (customType: string, data?: unknown) => {
      entries.push({
        type: 'custom',
        id: `e${entries.length + 1}`,
        parentId: entries.at(-1)?.id ?? null,
        timestamp: '',
        customType,
        data,
      });
    },
    appendUsage,
    sendUserMessage,
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion, quality/no-chained-type-assertions -- a deliberately partial fake of Pi's API
  btw(pi as unknown as ExtensionAPI);

  const model = { api: 'anthropic-messages', provider: 'provider', id: 'id' };
  const queue = [...streams];
  const ctx = {
    hasUI: true,
    model,
    signal: undefined,
    isIdle: () => idle,
    ui: { notify },
    sessionManager: {
      getBranch: () => entries,
      getEntries: () => entries,
      getLeafId: () => entries.at(-1)?.id ?? null,
    },
    modelRegistry: {
      streamSimple: (
        _model: unknown,
        context: { systemPrompt?: string; messages: Request['messages'] },
        options: { signal?: AbortSignal },
      ) => {
        requests.push({
          systemPrompt: context.systemPrompt,
          messages: context.messages,
        });
        return stream(queue.shift() ?? {}, options.signal);
      },
    },
  };

  return {
    entries,
    requests,
    shown,
    finished,
    appendUsage,
    sendUserMessage,
    notify,
    setIdle(value: boolean) {
      idle = value;
    },
    shutdown() {
      handlers.get('session_shutdown')?.();
    },
    run(name: string, args = '') {
      const handler = commands.get(name);
      if (handler === undefined) {
        throw new Error(`no command ${name}`);
      }
      return handler(args, ctx);
    },
    panel(asks: Array<PanelAsk>, noUi = false) {
      chatView.mockImplementation(
        async (_ctx: unknown, options: PanelOptions) => {
          if (noUi) {
            return false;
          }
          const typed =
            options.initialQuestion === undefined
              ? asks
              : [{ question: options.initialQuestion }, ...asks];
          for (const ask of typed) {
            const controller = new AbortController();
            options.signal?.addEventListener(
              'abort',
              () => {
                controller.abort();
              },
              { once: true },
            );
            const settled = new Promise<void>((resolve) => {
              options.ask(
                ask.question,
                {
                  append: (delta) => {
                    shown.push(delta);
                  },
                  finish: (error) => {
                    finished.push(error);
                    resolve();
                  },
                },
                controller.signal,
              );
            });
            if (ask.stop === true) {
              await tick();
              controller.abort();
            }
            await settled;
          }
          return true;
        },
      );
    },
  };
}

function stream(script: Scripted, signal: AbortSignal | undefined) {
  const deltas = script.deltas ?? [];
  const stopReason =
    script.hang === true ? 'aborted' : (script.stopReason ?? 'stop');
  const message = {
    role: 'assistant',
    content: [{ type: 'text', text: deltas.join('') }],
    api: 'anthropic-messages',
    provider: 'provider',
    model: 'id',
    usage: script.usage ?? USAGE,
    stopReason,
    errorMessage: script.errorMessage,
    timestamp: 0,
  };
  return {
    async *[Symbol.asyncIterator]() {
      for (const delta of deltas) {
        yield { type: 'text_delta', contentIndex: 0, delta, partial: message };
      }
      if (script.hang === true) {
        await new Promise<void>((resolve) => {
          signal?.addEventListener('abort', () => resolve(), { once: true });
        });
        yield { type: 'error', reason: 'aborted', error: message };
        return;
      }
      yield stopReason === 'error'
        ? { type: 'error', reason: 'error', error: message }
        : { type: 'done', reason: 'stop', message };
    },
    result: () => Promise.resolve(message),
  };
}

describe('/btw', () => {
  it('answers in the panel and saves the turn', async () => {
    const harness = setup([{ deltas: ['Hel', 'lo'], usage: USAGE }]);
    harness.panel([]);
    await harness.run('btw', 'what is X?');
    expect(chatView).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ initialQuestion: 'what is X?' }),
    );
    expect(harness.shown).toEqual(['Hel', 'lo']);
    expect(
      harness.entries.filter((entry) => entry.customType === ENTRY),
    ).toEqual([
      expect.objectContaining({
        data: { question: 'what is X?', answer: 'Hello', model: 'provider/id' },
      }),
    ]);
    expect(harness.appendUsage).toHaveBeenCalledTimes(1);
    expect(harness.appendUsage).toHaveBeenCalledWith({
      kind: 'btw',
      provider: 'provider',
      model: 'id',
      usage: USAGE,
    });
    expect(harness.requests[0]?.systemPrompt).toContain('no tools');
    expect(harness.requests[0]?.messages[0]?.content).toContain(
      'User: Refactor the parser',
    );
  });

  it('sends the thread so far with a follow-up', async () => {
    const harness = setup([{ deltas: ['a1'] }, { deltas: ['a2'] }]);
    harness.panel([{ question: 'q1' }, { question: 'q2' }]);
    await harness.run('btw');
    const messages = harness.requests[1]?.messages ?? [];
    expect(messages.map((message) => message.content)).toEqual([
      expect.stringContaining('<conversation>'),
      'q1',
      [{ type: 'text', text: 'a1' }],
      'q2',
    ]);
  });

  it('saves the partial answer when stopped', async () => {
    const harness = setup([{ deltas: ['Hel'], hang: true }]);
    harness.panel([{ question: 'q', stop: true }]);
    await harness.run('btw');
    expect(harness.finished).toEqual([undefined]);
    expect(harness.entries.at(-1)).toMatchObject({
      customType: ENTRY,
      data: { question: 'q', answer: 'Hel', model: 'provider/id' },
    });
  });

  it('saves nothing and shows the error when the call fails', async () => {
    const harness = setup([
      { stopReason: 'error', errorMessage: 'no credentials' },
    ]);
    harness.panel([{ question: 'q' }]);
    await harness.run('btw');
    expect(harness.finished).toEqual(['no credentials']);
    expect(harness.entries.some((entry) => entry.customType === ENTRY)).toBe(
      false,
    );
  });

  it('closes the panel and aborts on session shutdown, saving nothing', async () => {
    const harness = setup([{ deltas: ['Hel'], hang: true }]);
    harness.panel([{ question: 'q' }]);
    const run = harness.run('btw');
    await tick();
    harness.shutdown();
    await run;
    expect(harness.finished).toEqual([undefined]);
    expect(harness.entries.some((entry) => entry.customType === ENTRY)).toBe(
      false,
    );
    expect(harness.appendUsage).not.toHaveBeenCalled();
  });

  it('notifies without a UI', async () => {
    const harness = setup();
    harness.panel([], true);
    await harness.run('btw');
    expect(harness.notify).toHaveBeenCalledWith(
      '/btw needs the interactive UI.',
      'warning',
    );
  });
});

describe('/btw:new and /btw:inject', () => {
  it('/btw:new appends a reset and opens an empty thread', async () => {
    const harness = setup([{ deltas: ['a1'] }]);
    harness.panel([{ question: 'q1' }]);
    await harness.run('btw');
    harness.panel([]);
    await harness.run('btw:new');
    expect(harness.entries.at(-1)).toMatchObject({ customType: RESET });
    expect(chatView).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ turns: [] }),
    );
  });

  it('/btw:inject sends the summary as a follow-up while busy, then resets', async () => {
    const harness = setup([{ deltas: ['a1'] }, { deltas: ['Parser work'] }]);
    harness.panel([{ question: 'q1' }]);
    await harness.run('btw');
    harness.setIdle(false);
    await harness.run('btw:inject');
    expect(harness.requests[1]?.systemPrompt).toContain('no tools');
    expect(harness.sendUserMessage).toHaveBeenCalledWith(
      'Summary of my side questions:\n\nParser work',
      { deliverAs: 'followUp' },
    );
    expect(harness.entries.at(-1)).toMatchObject({ customType: RESET });
  });

  it('/btw:inject with an empty thread only notifies', async () => {
    const harness = setup();
    await harness.run('btw:inject');
    expect(harness.notify).toHaveBeenCalledWith(
      'No side questions to hand back.',
      'info',
    );
    expect(harness.sendUserMessage).not.toHaveBeenCalled();
    expect(harness.requests).toHaveLength(0);
  });
});
