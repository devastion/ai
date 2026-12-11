import { execFileSync } from 'node:child_process';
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

function git(cwd: string, args: ReadonlyArray<string>): void {
  execFileSync('git', args, {
    cwd,
    stdio: 'ignore',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  });
}

function lastText(request: ChatRequest | undefined): string {
  return request?.messages.at(-1)?.text ?? '';
}

function script(request: ChatRequest): Turn {
  if (lastText(request).includes('git diff HEAD')) {
    return { text: 'The change looks fine.' };
  }
  if (lastText(request) === 'again') {
    return { text: 'Back again.' };
  }
  return { text: 'Hi.' };
}

async function sessionWithHistory(): Promise<Tui> {
  model = await startMockModel(script);
  sandbox = await createSandbox({ model });
  await sandbox.write('a.txt', 'old');
  git(sandbox.project, ['init', '-q']);
  git(sandbox.project, ['add', '.']);
  git(sandbox.project, ['commit', '-q', '-m', 'initial']);
  await sandbox.write('a.txt', 'new');

  const open = sandbox.tui();
  tui = open;
  open.send('hello');
  await sleep(2000);
  open.send('Enter');
  expect(await open.waitFor((screen) => screen.includes('Hi.'))).toBe(true);
  return open;
}

describe('review (binary, TUI)', () => {
  it('reviews uncommitted changes on a fresh branch', async () => {
    const open = await sessionWithHistory();
    open.send('/review uncommitted');
    await sleep(1000);
    open.send('Enter');
    expect(
      await open.waitFor((screen) => screen.includes('The change looks fine.')),
    ).toBe(true);

    const review = model?.requests.find((request) =>
      lastText(request).includes('git diff HEAD'),
    );
    expect(review?.messages.some((m) => m.text.includes('hello'))).toBe(false);
    expect(lastText(review)).toContain('# review');
  });

  it('returns to the origin with end-review', async () => {
    const open = await sessionWithHistory();
    open.send('/review uncommitted');
    await sleep(1000);
    open.send('Enter');
    expect(
      await open.waitFor((screen) => screen.includes('The change looks fine.')),
    ).toBe(true);

    open.send('/end-review');
    await sleep(1000);
    open.send('Enter');
    expect(
      await open.waitFor((screen) => screen.includes('End the review')),
    ).toBe(true);
    open.send('Enter');
    await sleep(1000);

    open.send('again');
    await sleep(1000);
    open.send('Enter');
    expect(await open.waitFor((screen) => screen.includes('Back again.'))).toBe(
      true,
    );

    const next = model?.requests.at(-1);
    expect(next?.messages.some((m) => m.text.includes('hello'))).toBe(true);
    expect(next?.messages.some((m) => m.text.includes('git diff HEAD'))).toBe(
      false,
    );
  });
});
