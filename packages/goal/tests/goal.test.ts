import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import goal from '../src/index.ts';
import type { Goal } from '../src/state.ts';

const { confirm } = vi.hoisted(() => ({ confirm: vi.fn() }));

vi.mock('@devastion/ui/dialogs', () => ({
  createDialogs: () => ({ confirm }),
}));

vi.mock('@devastion/config/extension', async () => {
  const { Value } = await import('typebox/value');
  return {
    defineExtensionConfig: (
      _pi: unknown,
      options: { schema: Parameters<typeof Value.Default>[0] },
    ) => ({ get: () => Value.Default(options.schema, {}) }),
  };
});

interface Message {
  role: string;
  content: string | Array<{ type: string; text: string }>;
  customType?: string;
  usage?: { input: number; output: number };
}

interface Entry {
  type: string;
  customType: string;
  data?: unknown;
}

interface SettlePayload {
  outcome: string;
  entries: Array<Entry>;
  continue: boolean;
  context: {
    contextEntries: Array<Entry>;
    contextMessages: Array<Message>;
    llmMessages: Array<Message>;
    pendingMessages: Array<Message>;
    canContinue: boolean;
  };
}

interface EventPayload extends Partial<SettlePayload> {
  aborted?: boolean;
  text?: string;
  source?: string;
  reason?: string;
  message?: Message;
  messages?: Array<Message>;
}

interface HandlerResult {
  continue?: boolean;
  entries?: Array<Entry>;
  messages?: Array<Message>;
}

type Handler = (
  event: EventPayload & { type: string },
  ctx: FakeCtx,
) => HandlerResult | undefined;

interface Notice {
  message: string;
  level?: string;
}

interface Registered {
  handler: (args: string, ctx: FakeCtx) => Promise<void>;
  getArgumentCompletions?: (
    prefix: string,
  ) => Array<{ value: string; label: string }> | null;
}

interface Tool {
  execute(
    toolCallId: string,
    params: { summary?: string; reason?: string },
    signal: undefined,
    onUpdate: undefined,
    ctx: FakeCtx,
  ): Promise<{ content: Array<{ type: string; text: string }> }>;
}

interface FakeCtx {
  hasUI: boolean;
  isIdle(): boolean;
  sessionManager: { getBranch(): Array<unknown> };
  ui: {
    theme: { fg(tone: string, text: string): string };
    notify(message: string, level?: string): void;
    setStatus(key: string, text: string | undefined): void;
  };
}

interface FakeApi {
  on(event: string, handler: Handler): () => void;
  registerCommand(name: string, definition: Registered): void;
  registerTool(definition: { name: string } & Tool): void;
  appendEntry(customType: string, data: Goal | null): void;
  sendUserMessage(text: string, options?: { deliverAs?: string }): void;
  getActiveTools(): Array<string>;
  setActiveTools(names: Array<string>): void;
  events: { emit(channel: string, data: unknown): void };
}

function asApi(fake: FakeApi): ExtensionAPI {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion, quality/no-chained-type-assertions -- a deliberately partial fake of Pi's API
  return fake as unknown as ExtensionAPI;
}

const GOAL_TOOLS = ['read', 'bash', 'goal_complete', 'goal_blocked'];

interface Setup {
  idle?: boolean;
  hasUI?: boolean;
  branch?: Array<unknown>;
  activeTools?: Array<string>;
}

class Harness {
  readonly handlers = new Map<string, Array<Handler>>();
  readonly commands = new Map<string, Registered>();
  readonly tools = new Map<string, Tool>();
  readonly entries: Array<{ customType: string; data: Goal | null }> = [];
  readonly userMessages: Array<{
    text: string;
    options?: { deliverAs?: string };
  }> = [];
  readonly notices: Array<Notice> = [];
  readonly statuses: Array<string | undefined> = [];
  readonly ctx: FakeCtx;
  activeTools: Array<string>;

  constructor(setup: Setup) {
    this.activeTools = setup.activeTools ?? [...GOAL_TOOLS];
    const branch = setup.branch ?? [];
    const idle = setup.idle ?? true;
    const notices = this.notices;
    const statuses = this.statuses;
    this.ctx = {
      hasUI: setup.hasUI ?? true,
      isIdle: () => idle,
      sessionManager: { getBranch: () => branch },
      ui: {
        theme: { fg: (_tone, text) => text },
        notify(message, level) {
          notices.push({ message, level });
        },
        setStatus(_key, text) {
          statuses.push(text);
        },
      },
    };
    goal(asApi(this.fake()));
  }

  private fake(): FakeApi {
    return {
      on: (event, handler) => {
        const list = this.handlers.get(event) ?? [];
        list.push(handler);
        this.handlers.set(event, list);
        return () => undefined;
      },
      registerCommand: (name, definition) => {
        this.commands.set(name, definition);
      },
      registerTool: (definition) => {
        this.tools.set(definition.name, definition);
      },
      appendEntry: (customType, data) => {
        this.entries.push({ customType, data });
      },
      sendUserMessage: (text, options) => {
        this.userMessages.push({ text, options });
      },
      getActiveTools: () => this.activeTools,
      setActiveTools: (names) => {
        this.activeTools = names;
      },
      events: { emit: () => undefined },
    };
  }

  fire(event: string, payload: EventPayload): Array<HandlerResult | undefined> {
    return (this.handlers.get(event) ?? []).map((handler) =>
      handler({ type: event, ...payload }, this.ctx),
    );
  }

  async command(args: string, ctx: FakeCtx = this.ctx): Promise<void> {
    const registered = this.commands.get('goal');
    if (registered === undefined) {
      throw new Error('no /goal command registered');
    }
    await registered.handler(args, ctx);
  }

  tool(name: string): Tool {
    const tool = this.tools.get(name);
    if (tool === undefined) {
      throw new Error(`no ${name} tool registered`);
    }
    return tool;
  }

  lastGoal(): Goal | undefined {
    const entry = this.entries.findLast((e) => e.customType === 'goal');
    return entry?.data ?? undefined;
  }
}

function assistant(text: string, extra: Partial<Message> = {}): Message {
  return {
    role: 'assistant',
    content: [{ type: 'text', text }],
    ...extra,
  };
}

function boundary(
  texts: Array<string>,
  overrides: Partial<SettlePayload> = {},
): SettlePayload {
  return {
    outcome: 'completed',
    entries: [],
    continue: false,
    context: {
      contextEntries: [],
      contextMessages: [
        { role: 'user', content: 'fix tests' },
        ...texts.map((text) => assistant(text)),
      ],
      llmMessages: [],
      pendingMessages: [],
      canContinue: true,
    },
    ...overrides,
  };
}

function continues(result: HandlerResult | undefined): boolean {
  return result?.continue === true;
}

function entriesOf(result: HandlerResult | undefined): Array<Entry> {
  return result?.entries ?? [];
}

beforeEach(() => {
  confirm.mockReset();
});

describe('/goal start', () => {
  it('starts a goal and sends the objective when idle', async () => {
    const h = new Harness({});
    await h.command('fix tests');
    expect(h.lastGoal()).toMatchObject({
      status: 'active',
      objective: 'fix tests',
      autoTurns: 0,
    });
    expect(h.userMessages).toEqual([{ text: 'fix tests', options: undefined }]);
  });

  it('sends the objective as a follow-up while busy', async () => {
    const h = new Harness({ idle: false });
    await h.command('fix tests');
    expect(h.userMessages).toEqual([
      { text: 'fix tests', options: { deliverAs: 'followUp' } },
    ]);
  });

  it('rejects an empty objective with an error notice', async () => {
    const h = new Harness({});
    await h.command('--tokens 1k');
    expect(h.entries).toEqual([]);
    expect(h.notices.at(-1)).toMatchObject({ level: 'error' });
  });

  it('asks before replacing an unfinished goal, and keeps it on no', async () => {
    const h = new Harness({});
    await h.command('first');
    confirm.mockResolvedValueOnce(false);
    await h.command('second');
    expect(confirm).toHaveBeenCalledOnce();
    expect(h.lastGoal()).toMatchObject({ objective: 'first' });
    expect(h.userMessages.map((m) => m.text)).toEqual(['first']);
  });

  it('replaces the goal when the user confirms', async () => {
    const h = new Harness({});
    await h.command('first');
    confirm.mockResolvedValueOnce(true);
    await h.command('second');
    expect(h.lastGoal()).toMatchObject({ objective: 'second' });
    expect(h.userMessages.map((m) => m.text)).toEqual(['first', 'second']);
  });

  it('says the goal waits when plan mode has the goal tools narrowed', async () => {
    const h = new Harness({ activeTools: ['read'] });
    await h.command('fix tests');
    expect(h.notices.at(-1)?.message).toContain('plan mode');
    expect(h.lastGoal()).toMatchObject({ status: 'active' });
  });
});

describe('continuing at the boundary', () => {
  it('continues with the hidden continuation and the updated state', async () => {
    const h = new Harness({});
    await h.command('fix tests');
    const [result] = h.fire('agent_before_settle', boundary(['Working.']));
    expect(result).toMatchObject({ continue: true });
    const entries = entriesOf(result);
    expect(entries.at(-2)).toMatchObject({
      type: 'custom',
      customType: 'goal',
      data: { status: 'active', autoTurns: 1 },
    });
    expect(entries.at(-1)).toMatchObject({
      type: 'custom_message',
      customType: 'goal-continue',
      display: false,
      details: { goalId: expect.any(String) },
    });
    expect(entries.at(-1)).toHaveProperty(
      'content',
      expect.stringContaining('fix tests'),
    );
  });

  it('keeps the proposals of earlier handlers', async () => {
    const h = new Harness({});
    await h.command('fix tests');
    const earlier = { type: 'custom', customType: 'other', data: 1 };
    const [result] = h.fire(
      'agent_before_settle',
      boundary(['Working.'], { entries: [earlier] }),
    );
    expect(entriesOf(result)[0]).toBe(earlier);
  });

  it('does not continue with pending messages, and keeps the state', async () => {
    const h = new Harness({});
    await h.command('fix tests');
    const [result] = h.fire(
      'agent_before_settle',
      boundary(['Working.'], {
        context: {
          contextEntries: [],
          contextMessages: [],
          llmMessages: [],
          pendingMessages: [{ role: 'user', content: 'also this' }],
          canContinue: true,
        },
      }),
    );
    expect(continues(result)).toBe(false);
    expect(h.lastGoal()).toMatchObject({ status: 'active', autoTurns: 0 });
  });

  it('does not continue in plan mode', async () => {
    const h = new Harness({});
    await h.command('fix tests');
    h.activeTools = ['read', 'bash'];
    const [result] = h.fire('agent_before_settle', boundary(['Working.']));
    expect(continues(result)).toBe(false);
  });

  it('does not continue when the goal is paused', async () => {
    const h = new Harness({});
    await h.command('fix tests');
    await h.command('pause');
    const [result] = h.fire('agent_before_settle', boundary(['Working.']));
    expect(continues(result)).toBe(false);
  });

  it('does not continue after goal_complete', async () => {
    const h = new Harness({});
    await h.command('fix tests');
    await h
      .tool('goal_complete')
      .execute('c1', { summary: 'All done' }, undefined, undefined, h.ctx);
    const [result] = h.fire('agent_before_settle', boundary(['Done.']));
    expect(continues(result)).toBe(false);
  });

  it('keeps the goal when a run errors, and pauses it with the error', async () => {
    const h = new Harness({});
    await h.command('fix tests');
    const [result] = h.fire(
      'agent_before_settle',
      boundary([], { outcome: 'error' }),
    );
    expect(continues(result)).toBe(false);
    expect(entriesOf(result).at(-1)).toMatchObject({
      data: { status: 'paused' },
    });
    expect(h.notices.at(-1)?.message).toContain('Goal paused after an error');
  });
});

describe('stopping', () => {
  it('pauses on abort with a notice', async () => {
    const h = new Harness({});
    await h.command('fix tests');
    h.fire('agent_settled', { aborted: true });
    expect(h.lastGoal()).toMatchObject({ status: 'paused' });
    expect(h.notices.at(-1)?.message).toBe('Goal paused (/goal resume)');
  });

  it('does not pause on a settled run that was not aborted', async () => {
    const h = new Harness({});
    await h.command('fix tests');
    h.fire('agent_settled', { aborted: false });
    expect(h.lastGoal()).toMatchObject({ status: 'active' });
  });

  it('goal_complete finishes the goal and notifies', async () => {
    const h = new Harness({});
    await h.command('fix tests');
    await h
      .tool('goal_complete')
      .execute('c1', { summary: 'All done' }, undefined, undefined, h.ctx);
    expect(h.lastGoal()).toMatchObject({
      status: 'complete',
      note: 'All done',
    });
    expect(h.notices.at(-1)?.message).toContain('All done');
  });

  it('goal_blocked finishes the goal as blocked and notifies', async () => {
    const h = new Harness({});
    await h.command('fix tests');
    await h
      .tool('goal_blocked')
      .execute(
        'c1',
        { reason: 'Needs an API key' },
        undefined,
        undefined,
        h.ctx,
      );
    expect(h.lastGoal()).toMatchObject({
      status: 'blocked',
      note: 'Needs an API key',
    });
    expect(h.notices.at(-1)?.message).toContain('Needs an API key');
  });

  it('goal tools return an error without an active goal', async () => {
    const h = new Harness({});
    await expect(
      h
        .tool('goal_complete')
        .execute('c1', { summary: 'x' }, undefined, undefined, h.ctx),
    ).rejects.toThrow();
    await expect(
      h
        .tool('goal_blocked')
        .execute('c2', { reason: 'x' }, undefined, undefined, h.ctx),
    ).rejects.toThrow();
    expect(h.entries).toEqual([]);
  });

  it('counts assistant tokens while the goal is active', async () => {
    const h = new Harness({});
    await h.command('fix tests');
    h.fire('message_end', {
      message: assistant('Working.', { usage: { input: 400, output: 200 } }),
    });
    const [result] = h.fire('agent_before_settle', boundary(['Working.']));
    expect(entriesOf(result)[0]).toMatchObject({
      data: { tokensUsed: 600 },
    });
  });
});

describe('user input', () => {
  it('resets the automatic-turn counter on interactive input', async () => {
    const h = new Harness({});
    await h.command('fix tests');
    h.fire('agent_before_settle', boundary(['One.']));
    h.fire('agent_before_settle', boundary(['Two.']));
    h.fire('input', { text: 'also this', source: 'interactive' });
    const [result] = h.fire('agent_before_settle', boundary(['Three.']));
    expect(entriesOf(result)[0]).toMatchObject({ data: { autoTurns: 1 } });
  });

  it('keeps the counters for extension-sent input', async () => {
    const h = new Harness({});
    await h.command('fix tests');
    h.fire('agent_before_settle', boundary(['One.']));
    h.fire('agent_before_settle', boundary(['Two.']));
    h.fire('input', { text: 'continue', source: 'extension' });
    const [result] = h.fire('agent_before_settle', boundary(['Three.']));
    expect(entriesOf(result)[0]).toMatchObject({ data: { autoTurns: 3 } });
  });
});

describe('context', () => {
  it('keeps only the newest continuation message', () => {
    const h = new Harness({});
    const [result] = h.fire('context', {
      messages: [
        { role: 'custom', customType: 'goal-continue', content: 'old' },
        { role: 'user', content: 'hi' },
        { role: 'custom', customType: 'goal-continue', content: 'new' },
      ],
    });
    expect(result).toEqual({
      messages: [
        { role: 'user', content: 'hi' },
        { role: 'custom', customType: 'goal-continue', content: 'new' },
      ],
    });
  });
});

describe('pause, resume and clear', () => {
  it('pauses, resumes with a continuation message, and clears', async () => {
    const h = new Harness({});
    await h.command('fix tests');
    await h.command('pause');
    expect(h.lastGoal()).toMatchObject({ status: 'paused' });
    await h.command('resume');
    expect(h.lastGoal()).toMatchObject({
      status: 'active',
      autoTurns: 0,
      noProgress: 0,
    });
    expect(h.userMessages.at(-1)?.text).toContain('fix tests');
    await h.command('clear');
    expect(h.entries.at(-1)).toEqual({ customType: 'goal', data: null });
  });

  it('shows the goal with /goal and says when there is none', async () => {
    const h = new Harness({});
    await h.command('');
    expect(h.notices.at(-1)?.message).toContain('No goal');
    await h.command('fix tests');
    await h.command('');
    expect(h.notices.at(-1)?.message).toContain('fix tests');
  });
});

describe('restore from the branch', () => {
  it('restores the latest goal entry on session start', () => {
    const data = {
      id: 'g1',
      objective: 'fix tests',
      status: 'paused',
      tokensUsed: 0,
      autoTurns: 4,
      noProgress: 0,
    };
    const h = new Harness({
      branch: [{ type: 'custom', customType: 'goal', data }],
    });
    h.fire('session_start', { reason: 'resume' });
    expect(h.statuses.at(-1)).toBe('goal paused');
  });

  it('a new session has no goal', () => {
    const h = new Harness({ branch: [] });
    h.fire('session_start', { reason: 'new' });
    expect(h.statuses.at(-1)).toBeUndefined();
  });

  it('restores again when the tree changes', async () => {
    const branch: Array<unknown> = [];
    const h = new Harness({ branch });
    h.fire('session_start', { reason: 'startup' });
    branch.push({
      type: 'custom',
      customType: 'goal',
      data: {
        id: 'g2',
        objective: 'ship it',
        status: 'active',
        tokensUsed: 0,
        autoTurns: 0,
        noProgress: 0,
      },
    });
    h.fire('session_tree', {});
    expect(h.statuses.at(-1)).toBe('goal · 0/25 turns · 0 tokens');
  });
});

describe('status', () => {
  it('shows the goal while active and clears it when the goal ends', async () => {
    const h = new Harness({});
    await h.command('fix tests');
    expect(h.statuses.at(-1)).toBe('goal · 0/25 turns · 0 tokens');
    await h
      .tool('goal_complete')
      .execute('c1', { summary: 'done' }, undefined, undefined, h.ctx);
    expect(h.statuses.at(-1)).toBeUndefined();
  });
});
