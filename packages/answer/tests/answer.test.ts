import { describe, expect, it, vi } from 'vite-plus/test';
import type {
  ExtensionAPI,
  ExtensionCommandContext,
} from '@earendil-works/pi-coding-agent';
import answer from '../src/index.ts';

const options = vi.hoisted(() => ({ model: '' }));
const wizard = vi.hoisted(() => vi.fn());

vi.mock('@devastion/config/extension', () => ({
  defineExtensionConfig: () => ({
    get: () => ({ enabled: true, model: options.model }),
  }),
}));

vi.mock('@devastion/ui/dialogs', () => ({
  createDialogs: () => ({ wizard }),
}));

type Handler = (args: string, ctx: ExtensionCommandContext) => Promise<void>;

interface Harness {
  run: () => Promise<void>;
  sendUserMessage: ReturnType<typeof vi.fn>;
  notify: ReturnType<typeof vi.fn>;
  setStatus: ReturnType<typeof vi.fn>;
  complete: ReturnType<typeof vi.fn>;
}

interface Turn {
  stopReason?: string;
  text?: string;
}

const sessionModel = { provider: 'anthropic', id: 'claude-session' };
const extractionModel = { provider: 'anthropic', id: 'claude-extract' };

function reply(turn: Turn) {
  return {
    type: 'message',
    message: {
      role: 'assistant',
      stopReason: turn.stopReason ?? 'stop',
      content: [{ type: 'text', text: turn.text ?? '' }],
    },
  };
}

function setup(
  options: {
    turn?: Turn;
    branch?: Array<unknown>;
    extracted?: string;
    completeError?: Error;
    idle?: boolean;
  } = {},
): Harness {
  let handler: Handler | undefined;
  const sendUserMessage = vi.fn();
  const pi = {
    registerCommand: (_name: string, definition: { handler: Handler }) => {
      handler = definition.handler;
    },
    sendUserMessage,
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion, quality/no-chained-type-assertions -- a deliberately partial fake of Pi's API
  answer(pi as unknown as ExtensionAPI);

  const notify = vi.fn();
  const setStatus = vi.fn();
  const complete = vi.fn(() =>
    options.completeError
      ? Promise.reject(options.completeError)
      : Promise.resolve({
          role: 'assistant',
          stopReason: 'stop',
          content: [{ type: 'text', text: options.extracted ?? '' }],
        }),
  );
  const find = vi.fn((provider: string, id: string) =>
    provider === extractionModel.provider && id === extractionModel.id
      ? extractionModel
      : undefined,
  );
  const branch = options.branch ?? [
    reply(options.turn ?? { text: 'Which port should I use? Keep logs?' }),
  ];
  const ctx = {
    hasUI: true,
    model: sessionModel,
    signal: undefined,
    sessionManager: { getBranch: () => branch },
    modelRegistry: { find, complete, hasConfiguredAuth: () => true },
    isIdle: () => options.idle ?? true,
    ui: { notify, setStatus },
  };
  if (handler === undefined) {
    throw new Error('answer did not register its command');
  }
  const registered = handler;
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion, quality/no-chained-type-assertions -- a deliberately partial fake of Pi's command context
  const typed = ctx as unknown as ExtensionCommandContext;
  return {
    run: () => registered('', typed),
    sendUserMessage,
    notify,
    setStatus,
    complete,
  };
}

const TWO_QUESTIONS = JSON.stringify({
  questions: [
    { question: 'Which port?' },
    { question: 'Keep logs?', options: ['yes', 'no'] },
  ],
});

describe('/answer', () => {
  it('sends the answers as a user message', async () => {
    const harness = setup({ extracted: TWO_QUESTIONS });
    wizard.mockResolvedValueOnce([{ text: '8080' }, { value: 'yes' }]);
    await harness.run();
    expect(harness.sendUserMessage).toHaveBeenCalledTimes(1);
    expect(harness.sendUserMessage).toHaveBeenCalledWith(
      'My answers to your questions:\n\nQ: Which port?\nA: 8080\n\nQ: Keep logs?\nA: yes',
    );
  });

  it('builds a select step with other for options', async () => {
    const harness = setup({ extracted: TWO_QUESTIONS });
    wizard.mockResolvedValueOnce([{ text: '8080' }, { value: 'yes' }]);
    await harness.run();
    const options = wizard.mock.lastCall?.[1];
    expect(options.steps[0]).toMatchObject({ kind: 'input' });
    expect(options.steps[1]).toMatchObject({
      kind: 'select',
      options: [
        { value: 'yes', label: 'yes' },
        { value: 'no', label: 'no' },
      ],
      other: {},
    });
  });

  it('queues the answers while the agent is busy', async () => {
    const harness = setup({ extracted: TWO_QUESTIONS, idle: false });
    wizard.mockResolvedValueOnce([{ text: '8080' }, { value: 'yes' }]);
    await harness.run();
    expect(harness.sendUserMessage).toHaveBeenCalledWith(
      'My answers to your questions:\n\nQ: Which port?\nA: 8080\n\nQ: Keep logs?\nA: yes',
      { deliverAs: 'followUp' },
    );
  });

  it('sends nothing when the wizard is cancelled', async () => {
    const harness = setup({ extracted: TWO_QUESTIONS });
    wizard.mockResolvedValueOnce(undefined);
    await harness.run();
    expect(harness.sendUserMessage).not.toHaveBeenCalled();
  });

  it('refuses an unfinished reply and refuses when there is no reply', async () => {
    const aborted = setup({ turn: { stopReason: 'aborted', text: 'Which?' } });
    await aborted.run();
    expect(aborted.notify).toHaveBeenCalledWith(
      'No finished reply to answer.',
      expect.any(String),
    );
    expect(aborted.complete).not.toHaveBeenCalled();

    const empty = setup({ branch: [] });
    await empty.run();
    expect(empty.notify).toHaveBeenCalledWith(
      'No finished reply to answer.',
      expect.any(String),
    );
    expect(empty.complete).not.toHaveBeenCalled();
  });

  it('names the option for an unknown model', async () => {
    options.model = 'anthropic/nope';
    try {
      const harness = setup({ extracted: TWO_QUESTIONS });
      await harness.run();
      expect(harness.notify).toHaveBeenCalledWith(
        expect.stringMatching(/answer\.model[\s\S]*anthropic\/nope/),
        expect.any(String),
      );
      expect(harness.complete).not.toHaveBeenCalled();
    } finally {
      options.model = '';
    }
  });

  it('clears the status after extraction, also when complete throws', async () => {
    const extracted = setup({ extracted: TWO_QUESTIONS });
    wizard.mockResolvedValueOnce(undefined);
    await extracted.run();
    expect(extracted.setStatus.mock.calls).toEqual([
      ['answer', 'Reading questions…'],
      ['answer', undefined],
    ]);

    const failed = setup({ completeError: new Error('offline') });
    await failed.run();
    expect(failed.setStatus.mock.calls.at(-1)).toEqual(['answer', undefined]);
  });
});
