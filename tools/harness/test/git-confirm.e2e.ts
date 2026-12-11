import { execFileSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { createSandbox, startMockModel } from '../src/index.ts';
import type { MockModel, Sandbox, Tui } from '../src/index.ts';

let model: MockModel | undefined;
let sandbox: Sandbox | undefined;
let tui: Tui | undefined;

afterEach(async () => {
  tui?.close();
  await sleep(1000);
  await sandbox?.cleanup();
  await model?.close();
  sandbox = undefined;
  model = undefined;
  tui = undefined;
});

const IDENTITY = [
  '-c',
  'user.name=test',
  '-c',
  'user.email=test@example.com',
  '-c',
  'commit.gpgsign=false',
];

function git(cwd: string, ...args: Array<string>): string {
  return execFileSync('git', [...IDENTITY, ...args], { cwd, encoding: 'utf8' });
}

async function staged(): Promise<Sandbox> {
  model = await startMockModel([
    { toolCalls: [{ name: 'git_commit', arguments: { message: 'Change a' } }] },
    { text: 'Done.' },
  ]);
  sandbox = await createSandbox({ model });
  await sandbox.write('a.txt', 'one\n');
  git(sandbox.project, 'init', '-q', '-b', 'main');
  git(sandbox.project, 'add', '.');
  git(sandbox.project, 'commit', '-qm', 'initial');
  await sandbox.write('a.txt', 'two\n');
  git(sandbox.project, 'add', 'a.txt');
  return sandbox;
}

describe('git_commit confirmation (binary, TUI)', () => {
  it('commits when the user answers Yes in the dialog', async () => {
    const project = await staged();
    const open = project.tui();
    tui = open;
    open.send('Commit the change');
    await sleep(2000);
    open.send('Enter');
    expect(
      await open.waitFor((screen) => screen.includes('Commit 1 file(s)?')),
    ).toBe(true);
    open.send('Enter');
    expect(await open.waitFor((screen) => screen.includes('Done.'))).toBe(true);
    expect(git(project.project, 'log', '-1', '--format=%s').trim()).toBe(
      'Change a',
    );
  });

  it('does not commit when the user answers No in the dialog', async () => {
    const project = await staged();
    const open = project.tui();
    tui = open;
    open.send('Commit the change');
    await sleep(2000);
    open.send('Enter');
    expect(
      await open.waitFor((screen) => screen.includes('Commit 1 file(s)?')),
    ).toBe(true);
    open.send('Down', 'Enter');
    expect(await open.waitFor((screen) => screen.includes('Done.'))).toBe(true);
    expect(git(project.project, 'log', '-1', '--format=%s').trim()).toBe(
      'initial',
    );
    expect(git(project.project, 'diff', '--cached', '--name-only').trim()).toBe(
      'a.txt',
    );
  });
});
