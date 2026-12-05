import { describe, expect, it } from 'vitest';

import { view, wrapText } from '../src/layout.ts';
import { createState, reduce, toAnswers } from '../src/state.ts';
import type { DialogState, Key, KeyName } from '../src/state.ts';
import type { Question } from '../src/types.ts';

const single: Question = {
  header: 'Auth',
  question: 'Which auth?',
  options: [
    { label: 'Session', description: 'Server state' },
    { label: 'JWT', description: 'Stateless', recommended: true },
  ],
};
const multi: Question = {
  header: 'Features',
  question: 'Which features?',
  multiSelect: true,
  options: [{ label: 'A' }, { label: 'B' }, { label: 'C' }],
};

function press(state: Readonly<DialogState>, ...keys: readonly string[]): DialogState {
  let next = state;
  for (const key of keys) {
    const parsed: Key = key.length === 1 ? { kind: 'char', text: key } : { kind: key as KeyName };
    next = reduce(next, parsed);
  }
  return next;
}

function type(state: DialogState, text: string): DialogState {
  return press(state, ...text.split(''));
}

describe('state', () => {
  it('starts on the recommended option and submits it', () => {
    const start = createState([single]);

    expect(start.cursor).toBe(1);

    const end = press(start, 'enter', 'enter');

    expect(end.outcome).toBe('submitted');
    expect(toAnswers(end)).toStrictEqual([{ header: 'Auth', selected: ['JWT'], source: 'user' }]);
  });

  it('returns multi-select labels in option order', () => {
    let state = createState([multi]);
    state = press(state, 'down', 'down', 'space', 'up', 'up', 'space', 'enter', 'enter');

    expect(state.outcome).toBe('submitted');
    expect(toAnswers(state)[0]?.selected).toStrictEqual(['A', 'C']);
  });

  it('does not confirm a multi-select with nothing selected', () => {
    const state = press(createState([multi]), 'enter');

    expect(state.index).toBe(0);
    expect(state.answered).toStrictEqual([false]);
  });

  it('takes typed Other text', () => {
    let state = createState([single]);
    state = press(state, 'down', 'enter');

    expect(state.input).toBe('');

    state = type(state, 'use');
    state = press(state, 'space');
    state = type(state, 'JWT');
    state = press(state, 'enter', 'enter');

    expect(state.outcome).toBe('submitted');
    expect(toAnswers(state)).toStrictEqual([{ header: 'Auth', selected: [], other: 'use JWT', source: 'user' }]);
  });

  it('closes the input on escape without cancelling', () => {
    const state = press(createState([single]), 'down', 'enter', 'x', 'escape');

    expect(state.input).toBeUndefined();
    expect(state.outcome).toBeUndefined();
  });

  it('keeps answers when moving between questions', () => {
    let state = createState([single, multi]);
    state = press(state, 'enter');

    expect(state.index).toBe(1);

    state = press(state, 'left');

    expect(state.index).toBe(0);
    expect(state.answered).toStrictEqual([true, false]);
    expect(state.cursor).toBe(1);

    state = press(state, 'tab', 'shift-tab');

    expect(toAnswers(state)[0]?.selected).toStrictEqual(['JWT']);
  });

  it('cancels on escape', () => {
    expect(press(createState([single]), 'escape').outcome).toBe('cancelled');
  });

  it('sends the user back to unanswered questions from review', () => {
    const state = press(createState([single, multi]), 'enter', 'right', 'enter');

    expect(state.index).toBe(1);
    expect(state.outcome).toBeUndefined();
  });

  it('does not mutate the previous state', () => {
    const start = createState([multi]);
    const before = JSON.stringify(start);
    press(start, 'space', 'down');

    expect(JSON.stringify(start)).toBe(before);
  });
});

describe('view', () => {
  const long = 'word '.repeat(80);
  const questions: Question[] = [
    {
      header: 'Long',
      question: long,
      options: [
        { label: 'x'.repeat(150), description: long, recommended: true },
        { label: 'B', description: 'short' },
      ],
    },
    multi,
  ];

  it.each([80, 20])('never overflows at %i columns', (width) => {
    const first = createState(questions, long);
    const screens = [first, press(first, 'down', 'down', 'enter', 'x'), press(first, 'enter', 'right')];
    const widest = Math.max(...screens.flatMap((screen) => view(screen, width).map((line) => line.length)));

    expect(widest).toBeLessThanOrEqual(width);
  });

  it('marks recommended, descriptions, chips and the Other row', () => {
    const text = view(createState([single]), 80).join('\n');
    for (const part of ['(Recommended)', 'Stateless', '[Auth]', 'Other…', '( )']) {
      expect(text).toContain(part);
    }

    expect(view(createState([multi]), 80).join('\n')).toContain('[ ]');
  });

  it('wraps without losing words', () => {
    expect(wrapText('a bb ccc', 4).join('|')).toBe('a bb|ccc');
    expect(wrapText('abcdef', 4).join('|')).toBe('abcd|ef');
  });
});
