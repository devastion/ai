import { setTimeout as sleep } from 'node:timers/promises';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { createSandbox, findTmux, startMockModel } from '../src/index.ts';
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

const GENERATED = 'fix-login-redirect';
const TYPING_MS = 1000;
const QUIET_MS = 1500;

function isNamingRequest(request: ChatRequest): boolean {
  return (
    request.messages.at(-1)?.text.startsWith('Developer request:') === true
  );
}

function script(request: ChatRequest, index: number): Turn {
  return isNamingRequest(request)
    ? { text: 'Fix Login Redirect' }
    : { text: `Answer ${index}.` };
}

function namingRequests(): number {
  return model?.requests.filter(isNamingRequest).length ?? 0;
}

async function open(): Promise<Tui> {
  model = await startMockModel(script);
  sandbox = await createSandbox({ model });
  const started = sandbox.tui();
  tui = started;
  await started.settle();
  return started;
}

async function submit(screen: Tui, text: string): Promise<void> {
  const answers = model?.requests.length ?? 0;
  screen.send(text);
  await sleep(TYPING_MS);
  screen.send('Enter');
  if (!text.startsWith('/')) {
    expect(
      await screen.waitFor(() => (model?.requests.length ?? 0) > answers),
    ).toBe(true);
  }
  await screen.settle(QUIET_MS);
}

describe.skipIf(findTmux() === undefined)('session-name (binary, TUI)', () => {
  it('names an unnamed session after the second prompt, not the first', async () => {
    const screen = await open();
    await submit(screen, 'first prompt about login');
    expect(namingRequests()).toBe(0);
    await submit(screen, 'second prompt');
    expect(await screen.waitFor((text) => text.includes(GENERATED))).toBe(true);
    await submit(screen, 'third prompt');
    expect(namingRequests()).toBe(1);
  });

  it('leaves a session named with /name alone', async () => {
    const screen = await open();
    await submit(screen, '/name my-own-name');
    await submit(screen, 'first prompt about login');
    await submit(screen, 'second prompt');
    expect(namingRequests()).toBe(0);
    expect(screen.screen()).toContain('my-own-name');
    expect(screen.screen()).not.toContain(GENERATED);
  });
});
