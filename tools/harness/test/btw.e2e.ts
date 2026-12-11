import { setTimeout as sleep } from 'node:timers/promises';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { createSandbox, startMockModel } from '../src/index.ts';
import type {
  ChatRequest,
  MockModel,
  Sandbox,
  Tui,
  Turn,
} from '../src/index.ts';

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

function isSideRequest(request: ChatRequest): boolean {
  return request.messages.some((message) =>
    message.text.includes('You answer a side question'),
  );
}

function lastText(request: ChatRequest): string {
  return request.messages.at(-1)?.text ?? '';
}

function script(request: ChatRequest): Turn {
  if (isSideRequest(request)) {
    return {
      text: lastText(request).startsWith('Summarise')
        ? 'Summary: the notes say hello.'
        : 'The notes say hello.',
    };
  }
  if (lastText(request).startsWith('Read notes.txt')) {
    return { toolCalls: [{ name: 'read', arguments: { path: 'notes.txt' } }] };
  }
  if (request.messages.at(-1)?.role === 'tool') {
    return { text: 'I read the notes.' };
  }
  return { text: 'Noted.' };
}

describe('btw (binary, TUI)', () => {
  it('answers a side question without touching the main context', async () => {
    model = await startMockModel(script);
    sandbox = await createSandbox({ model });
    await sandbox.write('notes.txt', 'hello\n');

    const open = sandbox.tui();
    tui = open;
    open.send('Read notes.txt');
    await sleep(2000);
    open.send('Enter');
    expect(
      await open.waitFor((screen) => screen.includes('I read the notes.')),
    ).toBe(true);

    open.send('/btw what did you read?');
    await sleep(1000);
    open.send('Enter');
    expect(
      await open.waitFor((screen) => screen.includes('The notes say hello.')),
    ).toBe(true);
    open.send('Escape');
    await sleep(1000);

    open.send('Next prompt');
    await sleep(2000);
    open.send('Enter');
    expect(await open.waitFor((screen) => screen.includes('Noted.'))).toBe(
      true,
    );

    const side = model.requests.find(isSideRequest);
    expect(side?.tools).toEqual([]);
    expect(
      side?.messages.some((message) => message.text.includes('Tool call read')),
    ).toBe(true);
    expect(
      model.requests
        .at(-1)
        ?.messages.some((message) =>
          message.text.includes('what did you read?'),
        ),
    ).toBe(false);
  });

  it('hands the thread back with btw:inject', async () => {
    model = await startMockModel(script);
    sandbox = await createSandbox({ model });

    const open = sandbox.tui();
    tui = open;
    open.send('/btw what did you read?');
    await sleep(1000);
    open.send('Enter');
    expect(
      await open.waitFor((screen) => screen.includes('The notes say hello.')),
    ).toBe(true);
    open.send('Escape');
    await sleep(1000);

    open.send('/btw:inject');
    await sleep(1000);
    open.send('Enter');
    await sleep(4000);

    const handed = model.requests.findLast(
      (request) => !isSideRequest(request),
    );
    expect(
      handed?.messages
        .findLast((message) => message.role === 'user')
        ?.text.startsWith('Summary of my side questions:'),
    ).toBe(true);
  });
});
