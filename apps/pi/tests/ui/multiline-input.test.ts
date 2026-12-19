import { describe, expect, test } from 'vitest';

import { build, graphemeLength, samples } from '../harness/ui.ts';

const sample = samples.find(
  ({ name, state }) => name === 'Input' && state === 'Multiline',
);
const question = samples.find(
  ({ name, state }) => name === 'Question' && state === 'Multiple',
);
if (!sample || !question) {
  throw new Error('Required multiline gallery sample is missing.');
}

describe('multiline character limits', () => {
  test('counts grapheme clusters like the ask tool schema', () => {
    expect(graphemeLength('a👩‍👩‍👧‍👦é')).toBe(3);
    expect(graphemeLength('🙂'.repeat(2000))).toBe(2000);
  });

  test('blocks over-limit custom text without clearing the editor', () => {
    const view = build(question);
    for (let index = 0; index < 3; index++) {
      view.component.handleInput?.('\u001b[B');
      view.component.render(80);
    }
    view.component.handleInput?.('\r');
    view.component.render(80);
    for (let index = 0; index < 2001; index++) {
      view.component.handleInput?.('x');
    }
    const before = view.component.render(80).join('');
    expect(before).toContain('2001/2000');
    view.component.handleInput?.('\r');
    expect(view.closed()).toBe(false);
    expect(view.component.render(80).join('')).toContain('2001/2000');
  });

  test('asks the user to resize when the editor cannot fit', () => {
    const view = build(sample, 6);
    expect(view.component.render(80).join('')).toContain('Resize terminal');
  });

  test('Shift+Enter inserts a newline while Enter submits', () => {
    const view = build(sample);
    const before = view.component.render(80);
    view.component.handleInput?.('\u001b[13;2~');
    const after = view.component.render(80);
    expect(after.length).toBeGreaterThan(before.length);
    expect(view.closed()).toBe(false);
    view.component.handleInput?.('\r');
    expect(view.closed()).toBe(true);
  });
});
