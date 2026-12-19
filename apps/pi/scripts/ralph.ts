// Unattended issue loop: one fresh `pi --mode json` process per Backlog task.
// Run it in a dedicated git worktree, never in the main checkout.
//
//   node apps/pi/scripts/ralph.ts --cwd <worktree> [--budget 10] [--replay]
//
// --replay runs closed (Done) tasks to score the loop without changing them.

import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';

import { asRecord } from '@devastion/shared/json';

import {
  outcomeOf,
  parseEvents,
  pickTask,
  stopReason,
  summarize,
  taskPrompt,
  checksIn,
  needsHuman,
} from '../lib/ralph.ts';
import type { Outcome, Task } from '../lib/ralph.ts';

const run = promisify(execFile);

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

async function git(cwd: string, args: Array<string>) {
  const { stdout } = await run('git', args, { cwd, timeout: 10_000 });
  return stdout.trim();
}

// Refuses the main checkout: its git dir equals the common dir only there.
async function assertWorktree(cwd: string) {
  const [gitDir, common] = (
    await git(cwd, [
      'rev-parse',
      '--path-format=absolute',
      '--git-dir',
      '--git-common-dir',
    ])
  ).split('\n');
  if (!gitDir || gitDir === common) {
    throw new Error(
      'Refusing to run in the main checkout. Pass a dedicated worktree with --cwd.',
    );
  }
}

async function backlogJson(cwd: string, args: Array<string>) {
  const { stdout } = await run('backlog', [...args, '--json'], {
    cwd,
    timeout: 60_000,
  });
  return JSON.parse(stdout) as unknown;
}

function toTask(value: unknown): Task | undefined {
  const row = asRecord(value);
  if (!row || typeof row.id !== 'string') {
    return undefined;
  }
  return {
    id: row.id,
    title: typeof row.title === 'string' ? row.title : '',
    description: typeof row.description === 'string' ? row.description : '',
    status: typeof row.status === 'string' ? row.status : '',
    labels: Array.isArray(row.labels)
      ? row.labels.filter((label): label is string => typeof label === 'string')
      : [],
  };
}

async function listTasks(cwd: string): Promise<Array<Task>> {
  const value = asRecord(await backlogJson(cwd, ['task', 'list']));
  const rows = Array.isArray(value?.tasks) ? value.tasks : [];
  const tasks = rows.flatMap((item: unknown) => {
    const task = toTask(item);
    return task ? [task] : [];
  });
  // The list omits descriptions, so each task is read in full.
  return Promise.all(
    tasks.map(async (task) => {
      const full = toTask(await backlogJson(cwd, ['task', task.id]));
      return full ?? task;
    }),
  );
}

function piRun(cwd: string, prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      'pi',
      ['--mode', 'json', '--sandbox', 'workspace', prompt],
      { cwd, stdio: ['ignore', 'pipe', 'inherit'] },
    );
    let out = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      out += chunk;
    });
    child.once('error', reject);
    child.once('close', () => resolve(out));
  });
}

async function setStatus(cwd: string, task: Task, status: string) {
  await run('backlog', ['task', 'edit', task.id, '-s', status], {
    cwd,
    timeout: 60_000,
  });
}

async function markStuck(cwd: string, task: Task) {
  const labels = [...new Set([...task.labels, needsHuman])].join(',');
  await run('backlog', ['task', 'edit', task.id, '-l', labels], {
    cwd,
    timeout: 60_000,
  });
}

async function main() {
  const cwd = arg('--cwd');
  if (!cwd) {
    throw new Error('Usage: ralph.ts --cwd <worktree> [--budget N] [--replay]');
  }
  await assertWorktree(cwd);
  const budget = Number(arg('--budget') ?? '10');
  const replay = process.argv.includes('--replay');
  const status = replay ? 'Done' : 'To Do';
  const skipped = new Set<string>();
  const outcomes: Array<Outcome> = [];
  let spent = 0;
  let failuresInRow = 0;
  for (;;) {
    const tasks = (await listTasks(cwd)).filter(
      (task) => !skipped.has(task.id),
    );
    const task = pickTask(tasks, status);
    if (!task) {
      process.stdout.write('stop: no tasks left\n');
      break;
    }
    const checkList = checksIn(task.description);
    const events = parseEvents(await piRun(cwd, taskPrompt(task)));
    const outcome = outcomeOf(events, checkList);
    outcomes.push(outcome);
    spent += outcome.cost;
    skipped.add(task.id);
    if (replay) {
      process.stdout.write(
        `${task.id} gate=${outcome.gate} cost=${outcome.cost.toFixed(4)}\n`,
      );
    } else if (outcome.gate) {
      await setStatus(cwd, task, 'Done');
      failuresInRow = 0;
    } else {
      failuresInRow++;
      await markStuck(cwd, task);
    }
    const reason = stopReason({ spent, budget, failuresInRow });
    if (reason) {
      process.stdout.write(`stop: ${reason}\n`);
      break;
    }
  }
  process.stdout.write(`${JSON.stringify(summarize(outcomes))}\n`);
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
});
