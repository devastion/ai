import { describe, expect, test } from 'vitest';

import { build, problems, samples, title } from '../harness/ui.ts';

const printable = 'a b c x y z A Z 0 1 9 / ? ! - é 漢 👍'.split(' ');
const enter = '\r';
const escape = '\u001b';
const controls = ['\t', '\u007f', '\u0003', '\u0015', '\u0017'];
const navigation = ['[A', '[B', '[C', '[D', '[Z', '[5~', '[6~', '[H', '[F'];
const alphabet = [
  ...printable,
  ' ',
  enter,
  escape,
  ...controls,
  ...navigation.map((sequence) => escape + sequence),
];
const widths = [0, 1, 12, 40, 80, 133];
const seeds = [1, 2, 3, 4, 5];
const length = 150;

function random(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d_2b_79_f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function type(sample: (typeof samples)[number], seed: number) {
  const next = random(seed);
  const rows = seed % 2 ? 24 : 8;
  const typed: Array<string> = [];
  let view = build(sample, rows);
  for (let index = 0; index < length; index++) {
    const key = alphabet[Math.floor(next() * alphabet.length)] ?? '';
    const width = widths[index % widths.length] ?? 80;
    typed.push(key);
    const failure = (problem: string) =>
      `seed ${seed}, ${rows} rows, ${width} columns, after ${JSON.stringify(typed)}: ${problem}`;
    try {
      view.component.handleInput?.(key);
      const lines = view.component.render(width);
      const [problem] = problems(lines, width);
      if (problem) {
        return failure(problem);
      }
      if (lines.length > rows) {
        return failure(`${lines.length} lines`);
      }
    } catch (error) {
      return failure(
        error instanceof Error ? (error.stack ?? error.message) : String(error),
      );
    }

    if (view.closed()) {
      view = build(sample, rows);
    }
  }
  return undefined;
}

describe('random typing', () => {
  test.for(
    samples
      .filter((sample) => build(sample).component.handleInput)
      .map((sample) => ({ name: title(sample), sample })),
  )('$name survives it', ({ sample }) => {
    expect(seeds.map((seed) => type(sample, seed)).filter(Boolean)).toEqual([]);
  });
});
