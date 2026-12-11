import { describe, expect, it, vi } from 'vite-plus/test';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import question from '../src/index.ts';

vi.mock('@devastion/config/extension', async () => {
  const { Value } = await import('typebox/value');
  return {
    defineExtensionConfig: (
      _pi: unknown,
      options: { schema: Parameters<typeof Value.Default>[0] },
    ) => ({ get: () => Value.Default(options.schema, {}) }),
  };
});

interface FakeApi {
  registerTool(definition: { execute: Execute }): void;
  on(event: string, handler: () => void): () => void;
  events: { emit(channel: string, data: unknown): void };
}

/** The fake implements the methods this extension calls; Pi's ExtensionAPI has many more. */
function asApi(fake: FakeApi): ExtensionAPI {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion, quality/no-chained-type-assertions -- a deliberately partial fake of Pi's API
  return fake as unknown as ExtensionAPI;
}

interface Dialogs {
  /** The answers the user gives, in order: a menu entry picked by index, or a typed text; undefined cancels. */
  select?: Array<number | undefined>;
  input?: Array<string | undefined>;
}

interface FakeCtx {
  hasUI: boolean;
  ui: {
    select(title: string, options: Array<string>): Promise<string | undefined>;
    input(): Promise<string | undefined>;
  };
}

type Execute = (
  id: string,
  params: Call,
  signal: undefined,
  onUpdate: undefined,
  ctx: FakeCtx,
) => Promise<{ content: Array<{ text: string }>; details: unknown }>;

interface Call {
  prompt: string;
  options?: Array<string>;
  multiple?: boolean;
  allowOther?: boolean;
}

interface Result {
  text: string;
  details: unknown;
  menus: Array<Array<string>>;
  asked: number;
}

/** Loads the extension against a fake API and calls the question tool the way the agent does. */
async function callQuestion(
  call: Call,
  dialogs: Dialogs,
  hasUI = true,
): Promise<Result> {
  let execute: Execute | undefined;
  question(
    asApi({
      registerTool: (definition) => {
        execute = definition.execute;
      },
      on: () => () => {},
      events: { emit: () => {} },
    }),
  );

  const selects = [...(dialogs.select ?? [])];
  const inputs = [...(dialogs.input ?? [])];
  const menus: Array<Array<string>> = [];
  let asked = 0;
  const ctx = {
    hasUI,
    ui: {
      select: (_title: string, options: Array<string>) => {
        asked += 1;
        menus.push(options);
        const index = selects.shift();
        return Promise.resolve(
          index === undefined ? undefined : options[index],
        );
      },
      input: () => {
        asked += 1;
        return Promise.resolve(inputs.shift());
      },
    },
  };
  const result = await execute?.('id', call, undefined, undefined, ctx);
  return {
    text: result?.content[0]?.text ?? '',
    details: result?.details,
    menus,
    asked,
  };
}

describe('question tool', () => {
  it('returns the option the user picked', async () => {
    const result = await callQuestion(
      { prompt: 'Which?', options: ['red', 'blue'] },
      { select: [1] },
    );
    expect(result.text).toBe('User selected: blue');
    expect(result.details).toEqual({ answer: 'blue' });
  });

  it('offers a free-text option unless allowOther is false', async () => {
    const withOther = await callQuestion(
      { prompt: 'Which?', options: ['red', 'blue'] },
      { select: [2], input: ['green'] },
    );
    expect(withOther.menus[0]).toHaveLength(3);
    expect(withOther.text).toBe('User wrote: green');
    expect(withOther.details).toEqual({ answer: 'green' });

    const without = await callQuestion(
      { prompt: 'Which?', options: ['red', 'blue'], allowOther: false },
      { select: [0] },
    );
    expect(without.menus[0]).toEqual(['red', 'blue']);
  });

  it('asks a free-text question when there are no options', async () => {
    const result = await callQuestion(
      { prompt: 'Name?' },
      { input: [' Ada '] },
    );
    expect(result.text).toBe('User wrote: Ada');
    expect(result.details).toEqual({ answer: 'Ada' });
  });

  it('collects several options and an own answer', async () => {
    // Menu: red, blue, green, Other, Done. Toggle red, toggle green, Other, Done.
    const result = await callQuestion(
      { prompt: 'Which?', options: ['red', 'blue', 'green'], multiple: true },
      { select: [0, 2, 3, 4], input: ['teal'] },
    );
    expect(result.details).toEqual({ answers: ['red', 'green', 'teal'] });
    expect(result.text).toBe('User selected:\n- red\n- green\n- teal');
    expect(result.menus[1]?.[0]).toBe('[x] red');
  });

  it('lets the user unselect an option again', async () => {
    const result = await callQuestion(
      { prompt: 'Which?', options: ['red', 'blue'], multiple: true },
      { select: [0, 0, 1, 3] },
    );
    expect(result.details).toEqual({ answers: ['blue'] });
  });

  it('tells the model when the user declines', async () => {
    for (const call of [
      { prompt: 'Which?', options: ['a'] },
      { prompt: 'Which?', options: ['a'], multiple: true },
      { prompt: 'Name?' },
    ]) {
      const result = await callQuestion(call, {});
      expect(result.text).toContain('declined to answer');
      expect(result.details).toEqual({ declined: true });
    }
  });

  it('tells the model to proceed on its best assumption without a UI', async () => {
    const result = await callQuestion(
      { prompt: 'Which?', options: ['a'] },
      { select: [0] },
      false,
    );
    expect(result.text).toContain('No user available');
    expect(result.text).toContain('best assumption');
    expect(result.details).toEqual({ noUser: true });
    expect(result.asked).toBe(0);
  });
});
