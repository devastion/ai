import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, test } from 'vitest';

import feature from '../../extensions/feature.ts';
import { FeatureStore } from '../../lib/feature-store.ts';

type Handler = (event: unknown, ctx: unknown) => unknown;

// Answers `openspec` the way the real CLI does for the calls the feature makes.
function fakeOpenSpec(args: ReadonlyArray<string>, cwd: string) {
  const reply = (code: number, value: unknown) => ({
    code,
    stdout: JSON.stringify(value),
  });
  const [command, , name] = args;
  const root = existsSync(join(cwd, 'openspec')) ? { path: cwd } : null;
  if (command === 'list') {
    return reply(root ? 0 : 1, { changes: [], root });
  }
  if (command === 'status') {
    const changeRoot = join(cwd, 'openspec', 'changes', name ?? '');
    return existsSync(changeRoot)
      ? reply(0, { changeRoot })
      : reply(1, { changeRoot: null });
  }
  if (command === 'new') {
    mkdirSync(join(cwd, 'openspec', 'changes', name ?? ''), {
      recursive: true,
    });
    return { code: 0, stdout: '' };
  }
  if (command === 'validate') {
    return reply(0, { items: [{ valid: true }] });
  }
  return { code: 1, stdout: '' };
}

function harness(sessionId: string, choices: Array<string>, project = '/repo') {
  const handlers = new Map<string, Array<Handler>>();
  const commands = new Map<
    string,
    { handler: (args: string, ctx: unknown) => unknown }
  >();
  const sent: Array<string> = [];
  const selects: Array<Array<string>> = [];
  const statuses = new Map<string, string | undefined>();
  const notices: Array<string> = [];
  const pi = {
    exec: async (
      _command: string,
      args: ReadonlyArray<string>,
      options: { cwd: string },
    ) => fakeOpenSpec(args, options.cwd),
    on(event: string, handler: Handler) {
      handlers.set(event, [...(handlers.get(event) ?? []), handler]);
      return () => {};
    },
    registerCommand(
      name: string,
      options: { handler: (args: string, ctx: unknown) => unknown },
    ) {
      commands.set(name, options);
    },
    registerShortcut() {},
    sendUserMessage(text: string) {
      sent.push(text);
    },
    getAllTools() {
      return [];
    },
    events: {
      emit() {},
      on() {
        return () => {};
      },
    },
  };
  const ctx = {
    mode: 'rpc',
    hasUI: true,
    cwd: project,
    model: { provider: 'router', id: 'auto' },
    isIdle: () => true,
    isProjectTrusted: () => true,
    hasPendingMessages: () => false,
    sessionManager: { getSessionId: () => sessionId },
    ui: {
      notify(message: string) {
        notices.push(message);
      },
      setStatus(key: string, value: string | undefined) {
        statuses.set(key, value);
      },
      setWidget() {},
      select: async (_title: string, labels: Array<string>) => {
        selects.push(labels);
        const next = choices.shift();
        return next === undefined
          ? undefined
          : labels.find((label) => label.startsWith(next));
      },
      input: async () => undefined,
    },
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  feature(pi as never);
  const emit = async (event: string, payload: unknown = {}) => {
    for (const handler of handlers.get(event) ?? []) {
      await handler(payload, ctx);
    }
  };
  const settle = () =>
    new Promise((resolve) => {
      setTimeout(resolve, 5);
    });
  const reply = (text: string) => [
    {
      role: 'assistant',
      stopReason: 'stop',
      content: [{ type: 'text', text }],
    },
  ];
  return {
    ctx,
    sent,
    selects,
    statuses,
    notices,
    emit,
    settle,
    reply,
    command: async (args: string) => {
      await commands.get('feature')?.handler(args, ctx);
    },
  };
}

let directory: string;
let previous: string | undefined;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'feature-flow-'));
  previous = process.env.XDG_DATA_HOME;
  process.env.XDG_DATA_HOME = directory;
});

afterEach(() => {
  if (previous === undefined) {
    delete process.env.XDG_DATA_HOME;
  } else {
    process.env.XDG_DATA_HOME = previous;
  }
  rmSync(directory, { recursive: true, force: true });
});

test('walks from idea through specs to spec review, keeping accepted replies', async () => {
  const run = harness('session-1', ['Accept idea', 'Accept specs']);
  await run.emit('session_start');
  await run.command('Add a token budget');
  expect(run.sent[0]).toContain('Think through this idea and polish it');
  expect(run.sent[0]).toContain('Add a token budget');

  await run.emit('agent_start');
  await run.emit('agent_end', { messages: run.reply('## Problem\nBudget') });
  await run.emit('agent_settled', { aborted: false });
  await run.settle();
  expect(run.selects[0]).toContain('Accept idea → write specs');

  expect(run.sent[1]).toContain('Write the specs for the accepted idea.');
  await run.emit('agent_start');
  await run.emit('agent_end', { messages: run.reply('R1 budget is enforced') });
  await run.emit('agent_settled', { aborted: false });
  await run.settle();
  expect(run.statuses.get('feature')).toContain('Spec review · read-only');

  const store = new FeatureStore();
  const [feature] = store.list('/repo');
  expect(feature?.stage).toBe('spec_review');
  expect(store.latestArtifact(feature?.id ?? 0, 'specs')?.body).toBe(
    'R1 budget is enforced',
  );
  expect(store.latestArtifact(feature?.id ?? 0, 'idea')?.body).toBe(
    '## Problem\nBudget',
  );
  store.close();
  await run.emit('session_shutdown');
});

test('mirrors the accepted idea and specs into an OpenSpec change in an OpenSpec project', async () => {
  const project = join(directory, 'project');
  mkdirSync(join(project, 'openspec'), { recursive: true });
  const run = harness('session-o', ['Accept idea', 'Accept specs'], project);
  await run.emit('session_start');
  await run.command('Add a budget');
  await run.emit('agent_start');
  await run.emit('agent_end', { messages: run.reply('## Problem\nNo budget') });
  await run.emit('agent_settled', { aborted: false });
  await run.settle();
  expect(run.sent[0]).toContain('Think through this idea');

  await run.emit('agent_start');
  await run.emit('agent_end', {
    messages: run.reply(
      '### Requirement: Budget warning\nThe system SHALL warn.',
    ),
  });
  await run.emit('agent_settled', { aborted: false });
  await run.settle();
  expect(run.sent[1]).toContain('## ADDED Requirements');

  const change = join(project, 'openspec', 'changes', 'add-a-budget');
  expect(readFileSync(join(change, 'proposal.md'), 'utf8')).toContain(
    '## Problem\nNo budget',
  );
  expect(
    readFileSync(join(change, 'specs', 'add-a-budget', 'spec.md'), 'utf8'),
  ).toContain('### Requirement: Budget warning');
  await run.emit('session_shutdown');
});

test('resumes the bound feature in a new extension instance after restart', async () => {
  const first = harness('session-1', ['Pause']);
  await first.emit('session_start');
  await first.command('Add a token budget');
  await first.emit('agent_start');
  await first.emit('agent_end', {
    messages: first.reply('## Problem\nBudget'),
  });
  await first.emit('agent_settled', { aborted: false });
  await first.settle();
  await first.emit('session_shutdown');

  const store = new FeatureStore();
  const [paused] = store.list('/repo');
  expect(paused?.status).toBe('paused');
  expect(paused?.sessionId).toBeNull();
  store.close();

  const second = harness('session-2', []);
  await second.emit('session_start');
  expect(second.statuses.get('feature')).toBe('1 open feature');
  await second.command('');
  expect(second.selects[0]?.[1]).toContain('Add a token budget');
  await second.emit('session_shutdown');
});

test('a session bound to a feature shows its stage on start without a command', async () => {
  const seed = new FeatureStore();
  const bound = seed.create({
    cwd: '/repo',
    idea: 'Budget',
    stage: 'specs',
    sessionId: 'session-5',
  });
  seed.close();

  const run = harness('session-5', []);
  await run.emit('session_start');
  expect(run.statuses.get('feature')).toBe(
    `Feature #${bound.id} · Specs · read-only`,
  );
  await run.emit('session_shutdown');
});

test('lists archived features on request and unarchives them to paused', async () => {
  const seed = new FeatureStore();
  const old = seed.create({
    cwd: '/repo',
    idea: 'Old idea',
    stage: 'idea',
    sessionId: null,
  });
  seed.update(old.id, { status: 'archived' });
  seed.close();

  const run = harness('session-7', [
    'Show archived',
    `#${old.id} Old`,
    'Unarchive',
  ]);
  await run.emit('session_start');
  await run.command('list');
  expect(run.selects[0]).not.toContain(
    `#${old.id} Old idea · idea · archived · $0.00`,
  );
  expect(run.selects[0]).toContain('Show archived (1)');
  expect(run.selects[1]).toContain(
    `#${old.id} Old idea · idea · archived · $0.00`,
  );
  expect(run.selects[2]).toEqual([
    'Unarchive',
    'Costs by stage',
    'Delete',
    'Back',
  ]);

  const store = new FeatureStore();
  expect(store.get(old.id)?.status).toBe('paused');
  store.close();
  await run.emit('session_shutdown');
});

test('archives by id and deletes only after an explicit confirmation', async () => {
  const seed = new FeatureStore();
  const kept = seed.create({
    cwd: '/repo',
    idea: 'Keep me',
    stage: 'idea',
    sessionId: null,
  });
  const removed = seed.create({
    cwd: '/repo',
    idea: 'Remove me',
    stage: 'idea',
    sessionId: null,
  });
  seed.addArtifact(removed.id, 'idea', 'body');
  seed.close();

  const run = harness('session-9', ['Cancel', 'Delete']);
  await run.emit('session_start');
  expect(run.statuses.get('feature')).toBe('2 open features');
  await run.command(`archive #${kept.id}`);
  expect(run.statuses.get('feature')).toBe('1 open feature');
  await run.command(`delete #${removed.id}`);
  expect(run.selects[0]).toEqual(['Cancel', 'Delete']);
  expect(run.statuses.get('feature')).toBe('1 open feature');
  await run.command(`delete #${removed.id}`);
  expect(run.statuses.get('feature')).toBeUndefined();

  const store = new FeatureStore();
  expect(store.get(kept.id)?.status).toBe('archived');
  expect(store.list('/repo').map((item) => item.id)).not.toContain(kept.id);
  expect(store.get(removed.id)).toBeUndefined();
  expect(store.latestArtifact(removed.id, 'idea')).toBeUndefined();
  store.close();
  await run.emit('session_shutdown');
});

test('a feature open in one live session cannot be bound or archived by another', async () => {
  const first = harness('session-a', []);
  await first.emit('session_start');
  await first.command('Shared idea');
  const store = new FeatureStore();
  const [shared] = store.list('/repo');
  store.close();
  expect(shared).toBeDefined();

  const second = harness('session-b', []);
  await second.emit('session_start');
  await second.command(`resume #${shared?.id}`);
  expect(second.notices.at(-1)).toContain('open in another Pi session');
  expect(second.statuses.get('feature')).toBe('1 open feature');
  await second.command(`archive #${shared?.id}`);
  expect(second.notices.at(-1)).toContain('open in another Pi session');

  const after = new FeatureStore();
  expect(after.get(shared?.id ?? 0)?.status).toBe('active');
  expect(after.get(shared?.id ?? 0)?.sessionId).toBe('session-a');
  after.close();

  await first.emit('session_shutdown');
  await second.command(`resume #${shared?.id}`);
  const released = new FeatureStore();
  expect(released.get(shared?.id ?? 0)?.sessionId).toBe('session-b');
  released.close();
  await second.emit('session_shutdown');
});

test('RPC follow-ups are picked one at a time and each becomes a new feature', async () => {
  const seed = new FeatureStore();
  const parent = seed.create({
    cwd: '/repo',
    idea: 'Budget',
    stage: 'followups',
    sessionId: 'session-f',
  });
  seed.addArtifact(
    parent.id,
    'proposal',
    '## Design\n- x\n## Optional follow-ups\n- Show the budget in the footer\n- Per-project budgets\n- Export usage\n## Next options\n- y',
  );
  seed.close();

  const run = harness('session-f', [
    'Start selected',
    'Show the budget',
    'Per-project',
    'Done',
  ]);
  await run.emit('session_start');
  await run.command('');
  await run.settle();
  await run.settle();
  expect(run.selects[0]).toContain('Start selected follow-ups…');
  expect(run.selects[1]).toEqual([
    'Show the budget in the footer',
    'Per-project budgets',
    'Export usage',
    'Done',
  ]);
  expect(run.selects[2]).toEqual([
    'Per-project budgets',
    'Export usage',
    'Done',
  ]);

  const check = new FeatureStore();
  const titles = check.list('/repo').map((item) => item.title);
  expect(titles).toEqual(
    expect.arrayContaining([
      'Show the budget in the footer',
      'Per-project budgets',
    ]),
  );
  expect(titles).not.toContain('Export usage');
  check.close();
  await run.emit('session_shutdown');
});

test('a stage whose run returns no text stores no artifact', async () => {
  // No menu answers: the user has not accepted anything, so the stage must stay put.
  const run = harness('session-empty', []);
  await run.emit('session_start');
  await run.command('Add a token budget');
  await run.emit('agent_start');
  await run.emit('agent_end', { messages: run.reply('   ') });
  await run.emit('agent_settled', { aborted: false });
  await run.settle();

  const store = new FeatureStore();
  const [feature] = store.list('/repo');
  expect(feature?.stage).toBe('idea');
  expect(store.latestArtifact(feature?.id ?? 0, 'idea')).toBeUndefined();
  store.close();
  await run.emit('session_shutdown');
});

test('records step markers from implementation and continues while progress is made', async () => {
  const plan = `## Steps
1. Add the setting
2. Track the cost

## Step details
### 1. Add the setting
Edit the config.`;
  const seed = new FeatureStore();
  const created = seed.create({
    cwd: '/repo',
    idea: 'Budget',
    stage: 'plan',
    sessionId: 'session-1',
  });
  seed.addArtifact(created.id, 'plan', plan);
  seed.close();

  const run = harness('session-1', ['Implement here']);
  await run.emit('session_start');
  await run.command('');
  await run.settle();
  expect(run.selects[0]).toContain('Implement here');
  expect(run.sent.at(-1)).toContain('Implement the approved plan now');

  await run.emit('agent_start');
  await run.emit('agent_end', {
    messages: run.reply('Did step one [DONE:1] and started [ACTIVE:2]'),
  });
  await run.emit('agent_settled', { aborted: false });
  await run.settle();

  const store = new FeatureStore();
  expect(store.steps(created.id).map((step) => step.status)).toEqual([
    'done',
    'active',
  ]);
  expect(run.statuses.get('feature')).toBe('Feature #1 · implement 1/2');
  expect(run.sent.at(-1)).toContain('Continue the approved plan');
  store.close();
  await run.emit('session_shutdown');
});
