import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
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

async function repoWithTurn(): Promise<{ project: Sandbox; tui: Tui }> {
  model = await startMockModel([
    {
      toolCalls: [
        { name: 'write', arguments: { path: 'a.txt', content: 'new' } },
        { name: 'write', arguments: { path: 'b.txt', content: 'added' } },
      ],
    },
    { text: 'Done.' },
  ]);
  sandbox = await createSandbox({ model });
  await sandbox.write('a.txt', 'old');
  git(sandbox.project, ['init', '-q']);
  git(sandbox.project, ['add', '.']);
  git(sandbox.project, ['commit', '-q', '-m', 'initial']);

  const open = sandbox.tui();
  tui = open;
  open.send('Change the files');
  await sleep(2000);
  open.send('Enter');
  expect(await open.waitFor((screen) => screen.includes('Done.'))).toBe(true);
  return { project: sandbox, tui: open };
}

async function forkFirstMessage(open: Tui): Promise<void> {
  open.send('/fork');
  await sleep(2000);
  open.send('Enter');
  await sleep(2000);
  open.send('Enter');
  expect(
    await open.waitFor((screen) =>
      screen.includes('Restore files to this point?'),
    ),
  ).toBe(true);
}

describe('checkpoint (binary, TUI)', () => {
  it('restores files after forking a turn', async () => {
    const { project, tui: open } = await repoWithTurn();
    await forkFirstMessage(open);
    open.send('Enter');
    expect(
      await open.waitFor((screen) => screen.includes('Forked to new session')),
    ).toBe(true);

    expect(await project.read('a.txt')).toBe('old');
    expect(existsSync(join(project.project, 'b.txt'))).toBe(false);
  });

  it('keeps files when declined', async () => {
    const { project, tui: open } = await repoWithTurn();
    await forkFirstMessage(open);
    open.send('Down', 'Enter');
    expect(
      await open.waitFor((screen) => screen.includes('Forked to new session')),
    ).toBe(true);

    expect(await project.read('a.txt')).toBe('new');
    expect(existsSync(join(project.project, 'b.txt'))).toBe(true);
  });
});
