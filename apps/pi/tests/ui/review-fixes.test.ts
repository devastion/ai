import { visibleWidth } from '@earendil-works/pi-tui';
import { describe, expect, test } from 'vitest';

import {
  build,
  keys,
  occurrences,
  Picker,
  plain,
  samples,
  sliceCells,
  table,
  taskRows,
  theme,
} from '../harness/ui.ts';

function sample(name: string, state: string) {
  const found = samples.find(
    (item) => item.name === name && item.state === state,
  );
  if (!found) {
    throw new Error(`Missing sample ${name} / ${state}`);
  }
  return found;
}

function text(lines: ReadonlyArray<string>): string {
  return plain(lines).join('\n');
}

describe('search offsets', () => {
  test('match on the original text, so offsets survive case folding', () => {
    expect(occurrences('İstanbul port', 'port')).toEqual([[9, 13]]);
  });

  test('a query is matched literally', () => {
    expect(occurrences('a+b a.b', 'a.b')).toEqual([[4, 7]]);
  });
});

describe('styled slices', () => {
  test('a slice ends with the closing codes its styles need', () => {
    expect(sliceCells('\u001b[7mab\u001b[27m', 0, 2)).toMatch(
      // oxlint-disable-next-line no-control-regex
      /\u001b\[[\d;]*27[\d;]*m$/u,
    );
  });
});

describe('table', () => {
  test('flex columns share the room evenly', () => {
    const [, row = ''] = table(
      theme,
      30,
      [
        { header: 'A', width: 'flex' },
        { header: 'B', width: 'flex' },
      ],
      [['x'.repeat(20), 'y'.repeat(20)]],
    );
    expect(text([row])).toContain('x'.repeat(12));
    expect(text([row])).not.toContain('x'.repeat(14));
    expect(text([row])).toContain('y'.repeat(12));
    expect(text([row])).not.toContain('y'.repeat(14));
  });
});

describe('task rows', () => {
  test('the elapsed time keeps a gap from a long name and is never dropped', () => {
    const [row = ''] = taskRows(
      theme,
      30,
      [
        {
          name: 'a'.repeat(40),
          started: 0,
          finished: 1_234_000,
          status: 'done',
        },
      ],
      0,
    );
    expect(visibleWidth(row)).toBe(30);
    expect(text([row])).toMatch(/\S 1234s$/u);
  });
});

describe('text viewer', () => {
  test('the hunk badge shows the last hunk once the view cannot scroll further', () => {
    const view = build(sample('Text viewer', 'Diff hunk 2 of 3'), 24);
    view.component.handleInput?.(']');
    expect(text(view.component.render(80))).toContain('hunk 3/3');
  });

  test('the search line shows the query while it is being typed', () => {
    const view = build(sample('Text viewer', 'Search typing'), 24);
    const last = plain(view.component.render(80)).at(-1) ?? '';
    expect(last).toContain('wra');
  });

  test('? lists every key until any key closes it', () => {
    const view = build(sample('Text viewer', 'Key help'), 24);
    expect(text(view.component.render(80))).toContain('any key closes');
    view.component.handleInput?.('x');
    expect(text(view.component.render(80))).not.toContain('any key closes');
  });
});

describe('command palette', () => {
  test('Esc closes the palette like the other dialogs', () => {
    const view = build(sample('Palette', 'Default'), 24);
    view.component.handleInput?.('\u001b');
    expect(view.closed()).toBe(true);
  });

  test('Tab opens the details when there is no room for a preview', () => {
    const view = build(sample('Palette', 'Default'), 24);
    view.component.render(60);
    view.component.handleInput?.('\t');
    expect(view.closed()).toBe(true);
  });
});

describe('choice dialog', () => {
  test('Enter with nothing checked answers with the highlighted choice', () => {
    const view = build(sample('Question', 'Multiple'), 24);
    view.component.render(80);
    view.component.handleInput?.('\r');
    expect(view.closed()).toBe(true);
  });

  test('? lists the keys of the question', () => {
    const view = build(sample('Question', 'Default'), 24);
    view.component.render(80);
    view.component.handleInput?.('?');
    expect(text(view.component.render(80))).toContain('any key closes');
  });
});

describe('permission dialog', () => {
  test('a paged prompt fits its rows at narrow widths', () => {
    const paged = sample('Permission', 'Paged');
    for (const rows of [8, 10, 12, 16, 20, 24]) {
      for (const width of [24, 25, 26, 27, 28, 30]) {
        const { length } = build(paged, rows).component.render(width);
        expect(length, `${rows} rows, ${width} columns`).toBeLessThanOrEqual(
          rows,
        );
      }
    }
  });
});

describe('picker memory', () => {
  test('the filter and the row are kept when the picker reopens', () => {
    const memory = { query: 'op', selected: 1 };
    const answers: Array<string | undefined> = [];
    const picker = new Picker({
      title: 'Commands',
      items: [
        { value: 'a', label: 'Alpha op' },
        { value: 'b', label: 'Beta op' },
        { value: 'c', label: 'Gamma' },
      ],
      keybindings: keys,
      theme,
      height: () => 20,
      requestRender() {},
      done: (value) => answers.push(value),
      memory,
    });
    picker.render(60);
    picker.handleInput('\r');
    expect(answers).toEqual(['b']);
    expect(memory).toEqual({ query: 'op', selected: 1 });
  });
});

describe('question flow', () => {
  test('Enter moves to the next question and Left goes back', () => {
    const view = build(sample('Question flow', 'First question'), 24);
    view.component.render(80);
    view.component.handleInput?.('\r');
    expect(text(view.component.render(80))).toContain('Question 2 of 2');
    view.component.handleInput?.('\u001b[D');
    expect(text(view.component.render(80))).toContain('Question 1 of 2');
    expect(view.closed()).toBe(false);
  });

  test('the review submits the answers', () => {
    const view = build(sample('Question flow', 'Review'), 24);
    view.component.render(80);
    view.component.handleInput?.('\r');
    expect(view.closed()).toBe(true);
  });
});
