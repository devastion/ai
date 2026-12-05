/* oxlint-disable require-await, typescript/require-await, no-empty-function -- scenarios drive a fake pi with stub runners */
import { describe, expect, it } from 'vitest';

import { defaultConfig } from '../src/config.ts';
import type { HandoffConfig } from '../src/config.ts';
import type { Runner } from '../src/generate.ts';
import { createHandoff } from '../src/index.ts';
import { assistant, createContext, createFakePi, user } from './fake-pi.ts';
import type { ContextOptions, FakeContext } from './fake-pi.ts';

const BRANCH = [user('q'), assistant('a1', [['read', 'a.ts']]), user('q2'), assistant('a2')];
const NOW = new Date('2026-01-02T03:04:05.000Z');

type Setup = { run: (args?: string) => Promise<void>; fake: FakeContext; prompts: string[] };

function setup(
  options: ContextOptions & { config?: Partial<HandoffConfig>; runner?: Runner } = {},
): Setup & { entries: Array<{ type: string; data: unknown }> } {
  const pi = createFakePi();
  const prompts: string[] = [];
  const runner: Runner =
    options.runner ??
    (async (prompt) => {
      prompts.push(prompt);
      return 'chatter <handoff>\n## Next task\nDo it\n</handoff>';
    });
  createHandoff({
    load: async () => ({ config: { ...defaultConfig(), ...options.config }, warnings: [] }),
    runner,
    now: () => NOW,
  })(pi.api);
  const fake = createContext({ branch: BRANCH, ...options });
  return {
    run: async (args = '') => {
      await pi.command('handoff', args, fake.ctx);
    },
    fake,
    prompts,
    entries: pi.entries,
  };
}

const SEED =
  'Continue from this handoff. Read the files it lists before changing anything.\n\n<handoff>\n## Next task\nDo it\n</handoff>';

function messages(fake: FakeContext): string[] {
  return fake.record.notifications.map((item) => item.message);
}

describe('/handoff refusals', () => {
  it('refuses outside tui mode', async () => {
    const { run, fake, entries } = setup({ mode: 'rpc' });
    await run();

    expect(messages(fake)).toHaveLength(1);
    expect(fake.newSessions).toHaveLength(0);
    expect(entries).toHaveLength(0);
  });

  it('refuses while the agent runs', async () => {
    const { run, fake } = setup({ idle: false });
    await run();

    expect(messages(fake)).toStrictEqual(['Handoff works only while the agent is idle.']);
    expect(fake.newSessions).toHaveLength(0);
  });

  it('refuses with fewer than two assistant messages', async () => {
    const { run, fake, prompts } = setup({ branch: [user('q'), assistant('a')] });
    await run();

    expect(messages(fake)).toStrictEqual(['Nothing to hand off yet.']);
    expect(prompts).toHaveLength(0);
  });
});

describe('/handoff flow', () => {
  it('writes the brief, reviews it and seeds the new session', async () => {
    const { run, fake, entries, prompts } = setup({ editorAnswer: '## Next task\nDo it\n' });
    await run('fix bug');

    expect(prompts[0]).toContain('<focus>fix bug</focus>');
    expect(prompts[0]).toContain('<files_read>a.ts</files_read>');
    expect(fake.editorCalls[0]?.title).toBe('Handoff brief — edit, then save to continue');
    expect(entries).toStrictEqual([{ type: 'handoff:to', data: { focus: 'fix bug', createdAt: NOW.toISOString() } }]);
    expect(fake.newSessions).toHaveLength(1);
    expect(fake.newSessions[0]?.parentSession).toBe('/sessions/current.jsonl');
    expect(fake.next.editorText).toStrictEqual([SEED]);
    expect(fake.next.sent).toStrictEqual([]);
    expect(fake.next.record.notifications.map((item) => item.message)).toStrictEqual([
      'Handoff ready. Press Enter to start.',
    ]);
    expect(fake.manager.entries).toStrictEqual([
      {
        type: 'handoff:from',
        data: { fromSessionFile: '/sessions/current.jsonl', focus: 'fix bug' },
      },
    ]);
    expect(fake.manager.names).toStrictEqual(['handoff: fix bug']);
    expect(fake.record.statuses.get('handoff')).toBeUndefined();
    expect(fake.inputHandlers.size).toBe(0);
  });

  it('returns right after newSession without touching the old context', async () => {
    const { run, fake } = setup({ config: { review: false } });
    await run();

    expect(fake.editorCalls).toHaveLength(0);
    expect(messages(fake)).toStrictEqual([]);
    expect(fake.manager.names).toStrictEqual([]);
    expect(fake.next.editorText).toStrictEqual([SEED]);
  });

  it('truncates the session name to 40 characters', async () => {
    const { run, fake } = setup({ config: { review: false } });
    await run('x'.repeat(60));

    expect(fake.manager.names).toStrictEqual([`handoff: ${'x'.repeat(40)}`]);
  });

  it('sends the seed as a user message with autoSend', async () => {
    const { run, fake } = setup({ config: { review: false, autoSend: true } });
    await run();

    expect(fake.next.sent).toStrictEqual([SEED]);
    expect(fake.next.editorText).toStrictEqual([]);
    expect(fake.next.record.notifications.map((item) => item.message)).toStrictEqual(['Handoff sent.']);
  });

  it('does nothing more when the new session is cancelled', async () => {
    const { run, fake } = setup({ config: { review: false }, cancelled: true });
    await run();

    expect(fake.newSessions).toHaveLength(1);
    expect(fake.next.editorText).toStrictEqual([]);
  });
});

describe('/handoff cancellation and failures', () => {
  it('stops when the review editor is cancelled', async () => {
    const { run, fake, entries } = setup({ editorAnswer: undefined });
    await run();

    expect(messages(fake)).toStrictEqual(['Handoff cancelled.']);
    expect(entries).toHaveLength(0);
    expect(fake.newSessions).toHaveLength(0);
  });

  it('reports a runner error and clears the status', async () => {
    const { run, fake, entries } = setup({
      runner: async () => {
        throw new Error('boom');
      },
    });
    await run();

    expect(messages(fake)).toStrictEqual(['Handoff failed: boom.']);
    expect(fake.record.statuses.get('handoff')).toBeUndefined();
    expect(fake.inputHandlers.size).toBe(0);
    expect(entries).toHaveLength(0);
  });

  it('reports an empty brief', async () => {
    const { run, fake } = setup({ runner: async () => '<handoff>  </handoff>' });
    await run();

    expect(messages(fake)).toStrictEqual(['Handoff failed: the model returned no brief.']);
  });

  it('cancels on Esc', async () => {
    const { run, fake, entries } = setup({
      runner: async (_prompt, signal) =>
        new Promise<string>((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            reject(new Error('aborted'));
          });
        }),
    });
    const running = run();
    await Promise.resolve();

    expect(fake.record.statuses.get('handoff')).toBe('writing handoff…');

    fake.press('\u001B');
    await running;

    expect(messages(fake)).toStrictEqual(['Handoff cancelled.']);
    expect(fake.newSessions).toHaveLength(0);
    expect(entries).toHaveLength(0);
  });

  it('times out', async () => {
    const { run, fake } = setup({
      config: { timeoutMs: 10 },
      runner: async () => new Promise<string>(() => {}),
    });
    await run();

    expect(messages(fake)).toStrictEqual(['Handoff failed: timed out.']);
    expect(fake.record.statuses.get('handoff')).toBeUndefined();
  });
});
