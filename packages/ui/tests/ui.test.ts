import { describe, expect, it } from 'vite-plus/test';
import { getKeybindings, visibleWidth } from '@earendil-works/pi-tui';
import type { Component, TUI } from '@earendil-works/pi-tui';
import type {
  ExtensionUIContext,
  KeybindingsManager as PiKeybindings,
  Theme,
} from '@earendil-works/pi-coding-agent';
import { createDialogs, USER_WAIT_EVENT } from '../src/dialogs.ts';
import type { DialogContext } from '../src/dialogs.ts';
import { ListView } from '../src/list-view.ts';
import { DialogComponent, Panel } from '../src/panel.ts';
import { scrollView } from '../src/views.ts';

const ENTER = '\r';
const ESCAPE = '\u001B';

/** A theme that leaves text unstyled, so any escape sequence in the output came from somewhere else. */
const plain = {
  fg: (_color: string, text: string) => text,
  bg: (_color: string, text: string) => text,
  bold: (text: string) => text,
  strikethrough: (text: string) => text,
};

function asTheme(fake: typeof plain): Theme {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion, quality/no-chained-type-assertions -- a deliberately partial fake of Pi's Theme
  return fake as unknown as Theme;
}

/** The ui methods the kit calls; Pi's ExtensionUIContext has many more. */
type FakeUi = Partial<
  Pick<
    ExtensionUIContext,
    'custom' | 'select' | 'input' | 'confirm' | 'editor' | 'notify'
  >
>;

function context(ui: FakeUi): DialogContext {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion, quality/no-chained-type-assertions -- a deliberately partial fake of Pi's ui
  return { ui: ui as unknown as ExtensionUIContext };
}

/** A terminal user: shows the kit's component and presses `keys` in order. */
function pressing(keys: ReadonlyArray<string>): FakeUi {
  return {
    custom: (factory) =>
      new Promise((resolve) => {
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion, quality/no-chained-type-assertions -- the kit only calls requestRender
        const tui = { requestRender: () => undefined } as unknown as TUI;
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Pi's manager extends pi-tui's; the kit uses only pi-tui's part
        const keybindings = getKeybindings() as PiKeybindings;
        const component = factory(tui, asTheme(plain), keybindings, resolve);
        if ('then' in component) {
          throw new TypeError('the kit builds components synchronously');
        }
        for (const key of keys) {
          component.handleInput?.(key);
        }
      }),
  };
}

/** A mode without custom UI (RPC), with the built-in dialogs answered by `answers`. */
function withoutCustom(answers: FakeUi): FakeUi {
  return { custom: noCustomUi, ...answers };
}

/** RPC mode resolves custom() with undefined, although its type promises a result. */
function noCustomUi<T>(): Promise<T> {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- what RPC mode does
  return Promise.resolve(undefined as T);
}

function dialogs(events: Array<unknown> = []) {
  return createDialogs(
    {
      events: {
        emit: (channel: string, data: unknown) => {
          events.push({ channel, data });
        },
        on: () => () => undefined,
      },
    },
    'test',
  );
}

const OPTIONS = [
  { value: 'a', label: 'Alpha' },
  { value: 'b', label: 'Beta', description: 'second' },
  { value: 'c', label: 'Gamma' },
] as const;

function selectPressing(keys: Array<string>) {
  return dialogs().select(context(pressing(keys)), {
    title: 'Pick',
    options: OPTIONS,
  });
}

/** A multi-select dialog with an over-wide label, a wide-character label and a long body, rendered at `width`. */
function dialogLines(width: number): Array<string> {
  const theme = asTheme(plain);
  const view = new ListView({
    items: [
      {
        label: 'A label far wider than the terminal',
        description: 'and a long description',
      },
      { label: '日本語のラベルはとても長いです' },
    ],
    multiple: true,
    other: { label: 'Other', prompt: 'Yours:' },
    theme,
    keybindings: getKeybindings(),
    onDone: () => undefined,
  });
  const component: Component = new DialogComponent(
    new Panel(theme, 'A title that is long too', 'Body\n'.repeat(30)),
    view,
    () => undefined,
  );
  return [...component.render(width)];
}

describe('keys', () => {
  it('moves with j, k, g and G, and enter selects', async () => {
    expect(await selectPressing(['j', 'j', ENTER])).toEqual({ value: 'c' });
    expect(await selectPressing(['G', 'k', ENTER])).toEqual({ value: 'b' });
    expect(await selectPressing(['G', 'g', ENTER])).toEqual({ value: 'a' });
  });

  it('picks with a digit and cancels with escape', async () => {
    expect(await selectPressing(['2'])).toEqual({ value: 'b' });
    expect(await selectPressing([ESCAPE])).toBeUndefined();
  });

  it('toggles with space and digits in a multi-select', async () => {
    const picked = await dialogs().multiSelect(
      context(pressing([' ', 'j', '3', ENTER])),
      { title: 'Pick', options: OPTIONS },
    );
    expect(picked).toEqual({ values: ['a', 'c'] });
  });

  it('does not navigate on letters typed into the other field', async () => {
    const picked = await dialogs().select(
      context(pressing(['G', ENTER, 'h', 'j', 'k', 'l', 'g', 'G', ENTER])),
      { title: 'Pick', options: OPTIONS, other: {} },
    );
    expect(picked).toEqual({ other: 'hjklgG' });
  });

  it('walks a wizard step by step and submits from the review tab', async () => {
    const answers = await dialogs().wizard(
      context(pressing(['1', 'j', 'k', ENTER, ENTER])),
      {
        title: 'Setup',
        steps: [
          { kind: 'select', title: 'Kind', prompt: 'Which?', options: OPTIONS },
          { kind: 'input', title: 'Name', prompt: 'Name?' },
        ],
      },
    );
    expect(answers).toEqual([{ value: 'a' }, { text: 'jk' }]);
  });
});

describe('rendering', () => {
  it('fits every line in the width', () => {
    for (const width of [10, 20, 40]) {
      for (const line of dialogLines(width)) {
        expect(visibleWidth(line)).toBeLessThanOrEqual(width);
      }
    }
  });

  it('styles only through the theme', () => {
    // truncateToWidth resets styles around its ellipsis; a reset sets no colour.
    for (const line of dialogLines(40)) {
      expect(line.replaceAll('\u001B[0m', '')).not.toContain('\u001B[');
    }
  });
});

describe('fallbacks without custom UI', () => {
  it('select uses the built-in select, with descriptions and the body', async () => {
    const titles: Array<string> = [];
    const picked = await dialogs().select(
      context(
        withoutCustom({
          select: (title, menu) => {
            titles.push(title);
            return Promise.resolve(menu[1]);
          },
        }),
      ),
      { title: 'Pick', body: 'Why', options: OPTIONS },
    );
    expect(picked).toEqual({ value: 'b' });
    expect(titles).toEqual(['Pick\nWhy']);
  });

  it('select asks for the other answer with the built-in input', async () => {
    const picked = await dialogs().select(
      context(
        withoutCustom({
          select: (_title, menu) => Promise.resolve(menu.at(-1)),
          input: () => Promise.resolve(' mine '),
        }),
      ),
      { title: 'Pick', options: OPTIONS, other: {} },
    );
    expect(picked).toEqual({ other: 'mine' });
  });

  it('multiSelect toggles with repeated selects until Done', async () => {
    const rows = [0, 2, 3];
    const picked = await dialogs().multiSelect(
      context(
        withoutCustom({
          select: (_title, menu) => Promise.resolve(menu[rows.shift() ?? -1]),
        }),
      ),
      { title: 'Pick', options: OPTIONS },
    );
    expect(picked).toEqual({ values: ['a', 'c'] });
  });

  it('wizard asks each step, then confirms the answers', async () => {
    const confirmed: Array<string> = [];
    const answers = await dialogs().wizard(
      context(
        withoutCustom({
          select: (_title, menu) => Promise.resolve(menu[2]),
          input: () => Promise.resolve('Ada'),
          confirm: (_title, message) => {
            confirmed.push(message);
            return Promise.resolve(true);
          },
        }),
      ),
      {
        title: 'Setup',
        steps: [
          { kind: 'select', title: 'Kind', prompt: 'Which?', options: OPTIONS },
          { kind: 'input', title: 'Name', prompt: 'Name?' },
        ],
      },
    );
    expect(answers).toEqual([{ value: 'c' }, { text: 'Ada' }]);
    expect(confirmed).toEqual(['Kind: Gamma\nName: Ada']);
  });

  it('confirm uses the built-in confirm', async () => {
    const answer = await dialogs().confirm(
      context(withoutCustom({ confirm: () => Promise.resolve(true) })),
      { title: 'Sure?' },
    );
    expect(answer).toBe(true);
  });

  it('scrollView becomes a truncated notification', async () => {
    const notes: Array<string> = [];
    await scrollView(
      context(
        withoutCustom({
          notify: (message) => {
            notes.push(message);
          },
        }),
      ),
      {
        title: 'Log',
        text: Array.from({ length: 25 }, (_, i) => `line ${i + 1}`).join('\n'),
      },
    );
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain('line 20');
    expect(notes[0]).not.toContain('line 21');
    expect(notes[0]).toContain('5 more lines');
  });
});

describe('user wait announcements', () => {
  it('emits one user:blocked per dialog, before it waits', async () => {
    const events: Array<unknown> = [];
    const kit = dialogs(events);
    const ctx = context(pressing([ESCAPE]));
    await kit.select(ctx, { title: 'One', options: OPTIONS });
    await kit.multiSelect(ctx, { title: 'Two', options: OPTIONS });
    await kit.confirm(ctx, { title: 'Three' });
    await kit.input(ctx, { title: 'Four' });
    await kit.wizard(ctx, {
      title: 'Five',
      steps: [{ kind: 'input', title: 'Name', prompt: 'Name?' }],
    });
    await kit.editor(context({ editor: () => Promise.resolve(undefined) }), {
      title: 'Six',
    });
    expect(events).toEqual(
      ['One', 'Two', 'Three', 'Four', 'Five', 'Six'].map((summary) => ({
        channel: USER_WAIT_EVENT,
        data: { source: 'test', summary },
      })),
    );
  });
});
