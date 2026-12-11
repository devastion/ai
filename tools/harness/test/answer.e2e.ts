import { setTimeout as sleep } from 'node:timers/promises';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { createSandbox, startMockModel } from '../src/index.ts';
import type { MockModel, Sandbox, Tui } from '../src/index.ts';

let model: MockModel | undefined;
let sandbox: Sandbox | undefined;
let tui: Tui | undefined;

afterEach(async () => {
  tui?.close();
  tui = undefined;
  await sleep(1000);
  await sandbox?.cleanup();
  await model?.close();
  sandbox = undefined;
  model = undefined;
});

const QUESTIONS = JSON.stringify({
  questions: [
    { question: 'Which port should I use?' },
    { question: 'Keep logs?' },
  ],
});

describe('answer (binary, TUI)', () => {
  it('answers the questions of the last reply', async () => {
    model = await startMockModel((request) => {
      if (
        request.messages.some(
          (message) =>
            message.role === 'system' &&
            message.text.includes('extract the questions'),
        )
      ) {
        return { text: QUESTIONS };
      }
      if (
        request.messages.some((message) =>
          message.text.startsWith('My answers to your questions'),
        )
      ) {
        return { text: 'Thanks.' };
      }
      return { text: 'Which port should I use? And should I keep logs?' };
    });
    sandbox = await createSandbox({ model });

    const open = sandbox.tui();
    tui = open;
    open.send('Ask me');
    await sleep(2000);
    open.send('Enter');
    expect(
      await open.waitFor((screen) =>
        screen.includes('Which port should I use? And should I keep logs?'),
      ),
    ).toBe(true);

    open.send('/answer');
    await sleep(2000);
    open.send('Enter');
    expect(
      await open.waitFor((screen) => screen.includes('Answer the questions')),
    ).toBe(true);

    open.send('8080', 'Enter');
    await sleep(1000);
    open.send('yes', 'Enter');
    await sleep(1000);
    open.send('Enter');
    expect(await open.waitFor((screen) => screen.includes('Thanks.'))).toBe(
      true,
    );

    expect(model.requests[2]?.messages.at(-1)?.text).toContain(
      'Q: Which port should I use?\nA: 8080',
    );
  });
});
