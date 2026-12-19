import { describe, expect, test } from 'vitest';

import { build, plain, samples } from '../harness/ui.ts';

const sample = samples.find(
  ({ name, state }) => name === 'Question' && state === 'Long choices',
);
const longQuestion = samples.find(
  ({ name, state }) => name === 'Question' && state === 'Long question',
);
if (!sample || !longQuestion) {
  throw new Error('Required wrapped-question sample is missing.');
}

describe('wrapped choice scrolling', () => {
  test('page navigation reaches text in an oversized choice', () => {
    const component = build(sample, 10).component;
    const outputs = [
      plain(component.render(24)).join(' ').replaceAll(/\s+/gu, ' '),
    ];
    for (const key of ['\u001b[6~', '\u001b[5~', '\u001b[5~', '\u001b[5~']) {
      component.handleInput?.(key);
      outputs.push(
        plain(component.render(24)).join(' ').replaceAll(/\s+/gu, ' '),
      );
    }
    expect(outputs.some((text) => text.includes('Keep the'))).toBe(true);
    expect(outputs.some((text) => text.includes('current'))).toBe(true);
    expect(outputs.some((text) => text.includes('interface'))).toBe(true);
    expect(outputs.some((text) => text.includes('available'))).toBe(true);
    expect(outputs.some((text) => text.includes('narrow widths'))).toBe(true);
    expect(outputs.some((text) => text.includes('Replace the'))).toBe(true);
    expect(outputs.some((text) => text.includes('component'))).toBe(true);
  });

  test('does not confirm a choice until its row has actually rendered', () => {
    const view = build(longQuestion, 10);
    view.component.render(24);
    view.component.handleInput?.('\u001b[5~');
    view.component.render(24);
    view.component.handleInput?.('\r');
    view.component.handleInput?.('\r');
    expect(view.closed()).toBe(false);
    view.component.render(24);
    view.component.handleInput?.('\r');
    expect(view.closed()).toBe(true);
  });

  test('confirms the last choice once it has rendered', () => {
    const last = samples.find(
      ({ name, state }) => name === 'Question' && state === 'Default',
    );
    if (!last) {
      throw new Error('Required default question sample is missing.');
    }
    const view = build(last, 24);
    view.component.render(60);
    for (const key of ['\u001b[B', '\u001b[B']) {
      view.component.handleInput?.(key);
      view.component.render(60);
    }
    view.component.handleInput?.('\r');
    expect(view.closed()).toBe(true);
  });

  test('repeated rendering does not change the current physical page', () => {
    const component = build(sample, 10).component;
    component.render(24);
    component.handleInput?.('\u001b[6~');
    const first = component.render(24);
    expect(component.render(24)).toEqual(first);
  });
});
