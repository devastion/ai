import {
  createEventBus,
  CustomEditor,
  getSelectListTheme,
  initTheme,
} from '@earendil-works/pi-coding-agent';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import {
  KeybindingsManager,
  TUI_KEYBINDINGS,
  TuiMainScreen,
} from '@earendil-works/pi-tui';
import { expect, test, vi } from 'vitest';

import predict from '../../extensions/predict.ts';
import { installMask } from '../../lib/secrets.ts';

initTheme('dark', false);

const terminal = {
  start() {},
  stop() {},
  async drainInput() {},
  write() {},
  columns: 80,
  rows: 24,
  kittyProtocolActive: false,
  moveBy() {},
  hideCursor() {},
  showCursor() {},
  clearLine() {},
  clearFromCursor() {},
  clearScreen() {},
  setTitle() {},
  setProgress() {},
  setProgramStatus() {},
};

// Partial fake: the extension reads only the API members provided here.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion
const fakePi = (value: object) => value as ExtensionAPI;

const flush = () =>
  new Promise<void>((resolve) => {
    setImmediate(resolve);
  });

async function start(
  output: string,
  {
    events = createEventBus(),
    userText = 'Refactor the parser',
  }: { events?: ReturnType<typeof createEventBus>; userText?: string } = {},
) {
  const handlers = new Map<string, (...args: Array<unknown>) => unknown>();
  predict(
    fakePi({
      events,
      appendUsage() {},
      on(name: string, handler: (...args: Array<unknown>) => unknown) {
        handlers.set(name, handler);
      },
    }),
  );

  let factory: ((...args: Array<unknown>) => unknown) | undefined;
  const requests: Array<{ systemPrompt?: string; content: string }> = [];
  const modelRegistry = {
    find: (provider: string, id: string) => ({ provider, id }),
    streamSimple(
      _model: unknown,
      context: {
        systemPrompt?: string;
        messages: Array<{ content: string }>;
      },
    ) {
      requests.push({
        systemPrompt: context.systemPrompt,
        content: context.messages[0]?.content ?? '',
      });
      return {
        result: async () => ({
          role: 'assistant',
          stopReason: 'stop',
          content: [{ type: 'text', text: output }],
          usage: { totalTokens: 0, cost: { total: 0 } },
        }),
      };
    },
  };
  const ctx = {
    mode: 'tui',
    ui: {
      theme: { fg: (_token: string, text: string) => text },
      getEditorComponent: () => factory,
      setEditorComponent(next: typeof factory) {
        factory = next;
      },
      getEditorText: () => '',
    },
    model: { provider: 'p', id: 'm' },
    modelRegistry,
    isIdle: () => true,
    hasPendingMessages: () => false,
    sessionManager: {
      getBranch: () => [
        { type: 'message', message: { role: 'user', content: userText } },
        {
          type: 'message',
          message: {
            role: 'assistant',
            content: [{ type: 'text', text: 'Done.' }],
          },
        },
      ],
    },
  };

  await handlers.get('session_start')?.({}, ctx);
  const tui = new TuiMainScreen(terminal);
  tui.requestRender = () => undefined;
  const editor = factory?.(
    tui,
    { borderColor: (text: string) => text, selectList: getSelectListTheme() },
    new KeybindingsManager(TUI_KEYBINDINGS),
  );
  if (!(editor instanceof CustomEditor)) {
    throw new Error('predict did not install the editor');
  }
  // The TUI focuses the editor; predict finds its line through the cursor marker.
  editor.focused = true;

  const reply = {
    role: 'assistant',
    stopReason: 'stop',
    content: [{ type: 'text', text: 'Done.' }],
  };
  await handlers.get('agent_end')?.({ messages: [reply] }, ctx);
  await handlers.get('agent_settled')?.({ aborted: false }, ctx);

  return {
    requests,
    render: () => editor.render(80).join('\n'),
    settle: async () => {
      await vi.waitFor(() => expect(requests).toHaveLength(1));
      for (let index = 0; index < 3; index++) {
        await flush();
      }
    },
  };
}

test('shows the predicted message as ghost text in the empty editor', async () => {
  const run = await start('Run the tests next');
  await run.settle();
  await vi.waitFor(() => expect(run.render()).toContain('Run the tests next'));
});

test.each([
  ['a zero-width space', 'Run the tests\u200B'],
  ['a word joiner', 'Run the tests\u2060'],
  ['a byte order mark', 'Run the tests\uFEFF'],
  ['a tag character', 'Run the tests\u{E0061}'],
  ['a bidi isolate', 'Run the tests\u2066'],
])('rejects output with %s', async (_name, output) => {
  const run = await start(output);
  await run.settle();
  await flush();
  expect(run.render()).not.toContain('Run the tests');
});

test('does not send an unmasked registered value to the model', async () => {
  const events = createEventBus();
  const { close } = installMask(events);
  events.emit('secretify:register', { values: ['SYNTHETIC_VALUE'] });
  try {
    const run = await start('ok', {
      events,
      userText: 'Use SYNTHETIC_VALUE here',
    });
    await run.settle();
    expect(run.requests[0]?.content).not.toContain('SYNTHETIC_VALUE');
    expect(run.requests[0]?.content).toContain('Use');
  } finally {
    close();
  }
});
