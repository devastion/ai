import { describe, expect, it } from 'vitest';

import { insertAt, moveCursor, operate, paste } from '../src/core.ts';
import type { Doc, Register } from '../src/core.ts';
import { feed, INITIAL_STATE } from '../src/normal.ts';
import type { NormalState, Step } from '../src/normal.ts';

type Outcome = {
  readonly text: string;
  readonly insert: boolean;
};

/** `[x]` marks the Normal cursor, `|` the Insert cursor and `⏎` a newline. */
function parse(notation: string): Doc {
  const flat = notation.replaceAll('⏎', '\n');
  const open = flat.indexOf('[');
  const clean = flat.replace('[', '').replace(']', '');
  const before = clean.slice(0, open).split('\n');
  return {
    lines: clean.split('\n'),
    cursor: { line: before.length - 1, col: before.at(-1)?.length ?? 0 },
  };
}

function render(doc: Doc, insert: boolean): string {
  return doc.lines
    .map((line, index) => {
      if (index !== doc.cursor.line) {
        return line;
      }
      const { col } = doc.cursor;
      return insert
        ? `${line.slice(0, col)}|${line.slice(col)}`
        : `${line.slice(0, col)}[${line.slice(col, col + 1)}]${line.slice(col + 1)}`;
    })
    .join('⏎');
}

type Session = {
  readonly doc: Doc;
  readonly insert: boolean;
  readonly reg: Register | undefined;
};

function apply(session: Readonly<Session>, step: Step): Session {
  const { doc, reg } = session;
  if (step.kind === 'motion') {
    return { ...session, doc: { ...doc, cursor: moveCursor(doc, step.motion, step.count) ?? doc.cursor } };
  }
  if (step.kind === 'operate') {
    const result = operate(step.op, step.target, doc, step.count);
    if (!result) {
      return session;
    }
    return {
      doc: { lines: result.lines, cursor: result.cursor },
      reg: result.register ?? reg,
      insert: result.insert ?? false,
    };
  }
  if (step.kind === 'insert') {
    const result = insertAt(doc, step.at);
    return { ...session, doc: { lines: result.lines, cursor: result.cursor }, insert: true };
  }
  if (step.kind === 'paste' && reg) {
    const result = paste(doc, reg, step.before, step.count);
    return { ...session, doc: { lines: result.lines, cursor: result.cursor } };
  }
  return session;
}

function press(notation: string, keys: string): Outcome {
  let session: Session = { doc: parse(notation), insert: false, reg: undefined };
  let state: NormalState = INITIAL_STATE;
  for (const key of keys) {
    const transition = feed(state, key);
    ({ state } = transition);
    session = apply(session, transition.step);
  }
  return { text: render(session.doc, session.insert), insert: session.insert };
}

function run(keys: string): readonly Step[] {
  const steps: Step[] = [];
  let state: NormalState = INITIAL_STATE;
  for (const key of keys) {
    const transition = feed(state, key);
    ({ state } = transition);
    steps.push(transition.step);
  }
  return steps;
}

describe('motions', () => {
  it.each([
    { from: '[f]oo bar baz', keys: 'w', to: 'foo [b]ar baz' },
    { from: '[a] b c d', keys: '3w', to: 'a b c [d]' },
    { from: 'foo.[b]ar', keys: 'b', to: 'foo[.]bar' },
    { from: '[a]bcdefghijkl', keys: '10l', to: 'abcdefghij[k]l' },
    { from: '[a]b⏎cd⏎ef', keys: '2$', to: 'ab⏎c[d]⏎ef' },
    { from: 'a⏎b⏎ [c]', keys: 'gg', to: '[a]⏎b⏎ c' },
    { from: '[a]⏎b⏎ c', keys: '3G', to: 'a⏎b⏎ [c]' },
  ])('%s %s', ({ from, keys, to }) => {
    expect(press(from, keys).text).toBe(to);
  });
});

describe('operators', () => {
  it.each([
    { from: 'foo [b]ar⏎baz', keys: 'dw', to: 'foo[ ]⏎baz', insert: false },
    { from: '[f]oo bar', keys: 'cw', to: '| bar', insert: true },
    { from: '[a] b c d e f g', keys: '2d3w', to: '[g]', insert: false },
    { from: 'a⏎[b]⏎c', keys: 'dd', to: 'a⏎[c]', insert: false },
    { from: '[a]bc', keys: 'dd', to: '[]', insert: false },
    { from: ' [a]bc⏎x', keys: 'cc', to: ' |⏎x', insert: true },
    { from: 'a⏎[b]⏎c⏎d', keys: 'dj', to: 'a⏎[d]', insert: false },
    { from: '[a]bcdef', keys: '3x', to: '[d]ef', insert: false },
    { from: 'ab[c]d', keys: 'D', to: 'a[b]', insert: false },
  ])('%s %s', ({ from, keys, to, insert }) => {
    expect(press(from, keys)).toStrictEqual({ text: to, insert });
  });
});

describe('text objects', () => {
  it.each([
    { from: 'say "[h]ello" now', keys: 'ci"', to: 'say "|" now', insert: true },
    { from: '[s]ay "hi" now', keys: 'ci"', to: 'say "|" now', insert: true },
    { from: 'say "hi" [n]ow', keys: 'ci"', to: 'say "hi" [n]ow', insert: false },
    { from: 'say "[h]i" now', keys: 'da"', to: 'say [n]ow', insert: false },
    { from: 'f(a, ([b]), c)', keys: 'ci(', to: 'f(a, (|), c)', insert: true },
    { from: 'f(a, (b), [c])', keys: 'di(', to: 'f([)]', insert: false },
    { from: '{⏎ [x]⏎}', keys: 'di{', to: '{⏎[}]', insert: false },
    { from: 'foo [b]ar baz', keys: 'daw', to: 'foo [b]az', insert: false },
    { from: 'foo [b]ar', keys: 'daw', to: 'fo[o]', insert: false },
  ])('%s %s', ({ from, keys, to, insert }) => {
    expect(press(from, keys)).toStrictEqual({ text: to, insert });
  });
});

describe('paste', () => {
  it('pastes a yanked line below and lands on it', () => {
    expect(press('a⏎[b]⏎c', 'yyp').text).toBe('a⏎b⏎[b]⏎c');
  });

  it('pastes deleted characters count times with the cursor on the last one', () => {
    expect(press('[a]bc', 'x2p').text).toBe('ba[a]c');
  });
});

describe('pending state', () => {
  it('shows the pending keys', () => {
    expect(run('2d3')).toStrictEqual([
      { kind: 'pending', display: '2' },
      { kind: 'pending', display: '2d' },
      { kind: 'pending', display: '2d3' },
    ]);
  });

  it('multiplies counts', () => {
    expect(run('2d3w').at(-1)).toStrictEqual({
      kind: 'operate',
      op: 'd',
      target: { type: 'motion', key: 'w' },
      count: 6,
    });
  });

  it('treats 0 as a motion unless typing a count', () => {
    expect(run('0')).toStrictEqual([{ kind: 'motion', motion: '0', count: undefined }]);
    expect(run('10')).toStrictEqual([
      { kind: 'pending', display: '1' },
      { kind: 'pending', display: '10' },
    ]);
  });

  it('cancels a pending operator on Esc and resets', () => {
    const first = feed(INITIAL_STATE, 'd');
    const second = feed(first.state, '\u001B');

    expect(second).toStrictEqual({ state: INITIAL_STATE, step: { kind: 'cancel' } });
  });

  it('passes Esc through when nothing is pending', () => {
    expect(feed(INITIAL_STATE, '\u001B').step).toStrictEqual({ kind: 'passthrough' });
  });

  it('cancels on an unknown key after an operator and on a bad text object', () => {
    expect(run('dz').at(-1)).toStrictEqual({ kind: 'cancel' });
    expect(run('diz').at(-1)).toStrictEqual({ kind: 'cancel' });
    expect(run('dgx').at(-1)).toStrictEqual({ kind: 'cancel' });
  });

  it('cancels unknown printable keys and non-goal keys', () => {
    for (const key of 'zvq.m/ft;,%~rJ><Z:'.split('')) {
      expect(feed(INITIAL_STATE, key).step).toStrictEqual({ kind: 'cancel' });
    }
  });

  it('maps shortcuts, inserts, paste, undo and redo', () => {
    expect(run('x')[0]).toStrictEqual({
      kind: 'operate',
      op: 'd',
      target: { type: 'motion', key: 'l' },
      count: undefined,
    });
    expect(run('S')[0]).toStrictEqual({
      kind: 'operate',
      op: 'c',
      target: { type: 'line' },
      count: undefined,
    });
    expect(run('A')[0]).toStrictEqual({ kind: 'insert', at: 'A' });
    expect(run('3P')[1]).toStrictEqual({ kind: 'paste', before: true, count: 3 });
  });

  it('maps u to undo and Ctrl-R to redo', () => {
    expect(run('u')[0]).toStrictEqual({ kind: 'undo' });
    expect(feed(INITIAL_STATE, '\u0012').step).toStrictEqual({ kind: 'redo' });
  });
});
