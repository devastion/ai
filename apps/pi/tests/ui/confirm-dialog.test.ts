import { expect, test } from 'vitest';

import { build, plain, samples } from '../harness/ui.ts';

const sample = samples.find(
  ({ name, state }) => name === 'Permission' && state === 'Always',
);
if (!sample) {
  throw new Error('Required session-approval sample is missing.');
}

test('a wrapped session approval shows its scope and stays one choice', () => {
  const view = build(sample, 10);
  view.component.render(24);
  view.component.handleInput?.('\u001b[6~');
  view.component.render(24);
  view.component.handleInput?.('\u001b[6~');
  const lines = plain(view.component.render(24));
  expect(lines.length).toBeLessThanOrEqual(10);
  expect(lines.join('\n')).toContain('session)');
  view.component.handleInput?.('\u001b[B');
  view.component.render(24);
  view.component.handleInput?.('\u001b[B');
  view.component.render(24);
  view.component.handleInput?.('\r');
  expect(view.closed()).toBe(true);
});

test('resizing below the space needed for wrapped answers resets to deny', () => {
  const view = build(sample, 8);
  const lines = plain(view.component.render(24));
  expect(lines.join('\n')).toContain('Resize to review');
  view.component.handleInput?.('\r');
  expect(view.closed()).toBe(true);
});
