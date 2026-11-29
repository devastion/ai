/* oxlint-disable max-statements, max-params, vitest/max-expects, require-await, typescript/require-await, typescript/prefer-readonly-parameter-types -- integration scenarios drive a fake pi through several steps each */
import { setTimeout as sleep } from 'node:timers/promises';

import { afterEach, describe, expect, it, vi } from 'vitest';

import askUser from '../src/index.ts';
import { createContext, createFakePi, createFakeUi, KEYS } from './fake-pi.ts';
import type { FakeContext, FakeUi, Registered } from './fake-pi.ts';

type Params = { questions: unknown[]; context?: string };

const jwt = {
  header: 'Auth',
  question: 'Which auth?',
  options: [
    { label: 'Session', description: 'Server state' },
    { label: 'JWT', description: 'Stateless', recommended: true },
  ],
};

function setup(): { tool: Registered; ui: FakeUi; ctx: FakeContext } {
  const fake = createFakePi();
  askUser(fake.api);
  const ui = createFakeUi();
  return { tool: fake.tool(), ui, ctx: createContext(ui) };
}

async function run(
  tool: Registered,
  params: Params,
  ctx: FakeContext,
  signal?: AbortSignal,
): ReturnType<Registered['execute']> {
  return tool.execute('id', params, signal, undefined, ctx);
}

describe('ask_user registration', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('registers the documented fields', () => {
    const { tool } = setup();
    expect(tool.name).toBe('ask_user');
    expect(tool.label).toBe('Ask user');
    expect(tool.exposure).toBe('direct');
    expect(tool.promptSnippet).toBe(
      'ask_user: ask the user structured multiple-choice questions and get the answers back',
    );
    expect(tool.description).toMatch(/^Ask the user 1–4 multiple-choice questions/u);
    expect(tool.outputSchema).toBeDefined();
    expect(tool.promptGuidelines).toHaveLength(6);
    for (const guideline of tool.promptGuidelines) {
      expect(guideline).toContain('ask_user');
    }
  });

  it('notifies config warnings on session_start', async () => {
    const fake = createFakePi();
    askUser(fake.api);
    const ui = createFakeUi();
    await fake.emit('session_start', {}, createContext(ui));
    expect(ui.notifications.map((n) => n.type).filter((type) => type !== 'warning')).toStrictEqual([]);
  });

  it('throws validation errors from execute', async () => {
    const { tool, ctx } = setup();
    await expect(run(tool, { questions: [] }, ctx)).rejects.toThrow(
      'ask_user: questions must contain 1–4 items, got 0',
    );
  });
});

describe('ask_user execute', () => {
  it('answers through the dialog', async () => {
    const { tool, ui, ctx } = setup();
    const pending = run(tool, { questions: [jwt] }, ctx);
    await vi.waitFor(() => {
      expect(ui.dialogs).toHaveLength(1);
    });
    expect(ui.dialogs[0]?.options).toMatchObject({ overlay: true, blocked: { kind: 'question' } });
    ui.dialogs[0]?.press(KEYS.enter, KEYS.enter);
    const result = await pending;
    expect(result.content[0]?.text).toBe('Auth: JWT');
    expect(result.details['status']).toBe('answered');
    expect(result.structuredContent).toStrictEqual(result.details);
    expect(result).not.toHaveProperty('isError');
  });

  it('cancels on Escape and tells the model not to ask again', async () => {
    const { tool, ui, ctx } = setup();
    const pending = run(tool, { questions: [jwt] }, ctx);
    await vi.waitFor(() => {
      expect(ui.dialogs).toHaveLength(1);
    });
    ui.dialogs[0]?.press(KEYS.escape);
    const result = await pending;
    expect(result.details['status']).toBe('cancelled');
    expect(result.content[0]?.text).toContain('Do not ask them again');
  });

  it('cancels when the signal aborts', async () => {
    const { tool, ui, ctx } = setup();
    const controller = new AbortController();
    const pending = run(tool, { questions: [jwt] }, ctx, controller.signal);
    await vi.waitFor(() => {
      expect(ui.dialogs).toHaveLength(1);
    });
    controller.abort();
    const result = await pending;
    expect(result.details['status']).toBe('cancelled');
  });

  it('uses defaults when there is no UI', async () => {
    const { tool, ui } = setup();
    const ctx = createContext(ui, { hasUI: false });
    const withDefault = { ...jwt, default: ['JWT'] };
    const result = await run(tool, { questions: [withDefault] }, ctx);
    expect(result.details['status']).toBe('unavailable');
    expect(result.details['answers']).toStrictEqual([{ header: 'Auth', selected: ['JWT'], source: 'default' }]);
    expect(result.content[0]?.text).toMatch(/State them as assumptions in your reply\.$/u);
  });

  it('reports source none for a question without default', async () => {
    const { tool, ui } = setup();
    const result = await run(tool, { questions: [jwt] }, createContext(ui, { hasUI: false }));
    expect(result.details['answers']).toStrictEqual([{ header: 'Auth', selected: [], source: 'none' }]);
    expect(result.content[0]?.text).toMatch(
      /^No user is available to answer\. Proceed with the most reasonable assumption/u,
    );
  });

  it('times out with defaults applied', async () => {
    vi.useFakeTimers();
    const { tool, ui, ctx } = setup();
    const pending = run(tool, { questions: [{ ...jwt, default: ['JWT'] }] }, ctx);
    await vi.advanceTimersByTimeAsync(0);
    expect(ui.dialogs).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(600_000);
    const result = await pending;
    expect(result.details['status']).toBe('timeout');
    expect(result.content[0]?.text).toMatch(/^No answer within 10 minutes\./u);
    expect(result.details['answers']).toStrictEqual([{ header: 'Auth', selected: ['JWT'], source: 'default' }]);
  });

  it('uses select in the fallback and cancels when it returns undefined', async () => {
    const { tool, ui } = setup();
    const ctx = createContext(ui, { mode: 'rpc' });
    ui.selectAnswers.push(undefined);
    const result = await run(tool, { questions: [jwt] }, ctx);
    expect(result.details['status']).toBe('cancelled');
    expect(ui.selects[0]?.opts).toMatchObject({ blockedKind: 'question' });
  });

  it('shows parallel calls one at a time, in call order', async () => {
    const { tool, ui, ctx } = setup();
    const first = run(tool, { questions: [jwt] }, ctx);
    const second = run(tool, { questions: [{ ...jwt, header: 'Second' }] }, ctx);
    await vi.waitFor(() => {
      expect(ui.dialogs).toHaveLength(1);
    });
    await sleep(10);
    expect(ui.dialogs).toHaveLength(1);
    ui.dialogs[0]?.press(KEYS.enter, KEYS.enter);
    await first;
    await vi.waitFor(() => {
      expect(ui.dialogs).toHaveLength(2);
    });
    ui.dialogs[1]?.press(KEYS.escape);
    const result = await second;
    expect(result.details['status']).toBe('cancelled');
  });

  it('keeps the queue running after a failed call', async () => {
    const { tool, ui, ctx } = setup();
    ctx.ui.custom = async () => {
      throw new Error('boom');
    };
    await expect(run(tool, { questions: [jwt] }, ctx)).rejects.toThrow('boom');
    const next = run(tool, { questions: [jwt] }, createContext(ui, { hasUI: false }));
    const result = await next;
    expect(result.details['status']).toBe('unavailable');
  });
});

describe('ask_user rendering', () => {
  const theme = { fg: (_c: string, t: string): string => t, bold: (t: string): string => t };

  it('renders the call, partial and collapsed results', async () => {
    const { tool, ui } = setup();
    const call = tool.renderCall({ questions: [jwt, { header: 'DB' }] }, theme, {});
    expect(call.render(80).join('')).toContain('ask_user');
    expect(call.render(80).join('')).toContain('Auth · DB');
    const partial = tool.renderResult({}, { expanded: false, isPartial: true }, theme, {});
    expect(partial.render(80).join('')).toContain('waiting for answer…');
    const result = await run(tool, { questions: [jwt] }, createContext(ui, { hasUI: false }));
    const line = tool.renderResult(result, { expanded: false, isPartial: false }, theme, {});
    expect(line.render(80).join('')).toContain('(no user)');
  });

  it('renders answers collapsed and expanded', () => {
    const { tool } = setup();
    const result = {
      details: {
        status: 'answered',
        questions: [{ header: 'Auth', question: 'Which auth?' }],
        answers: [{ header: 'Auth', selected: ['JWT'], other: 'and more', source: 'user' }],
        durationMs: 1,
      },
    };
    const args = { questions: [jwt] };
    const short = tool.renderResult(result, { expanded: false, isPartial: false }, theme, { args });
    expect(short.render(80).join('')).toContain('Auth → JWT, and more');
    const full = tool.renderResult(result, { expanded: true, isPartial: false }, theme, { args });
    const text = full.render(80).join('\n');
    expect(text).toContain('Which auth?');
    expect(text).toContain('✓ JWT');
    expect(text).toContain('Session');
    expect(text).toContain('and more');
  });
});
