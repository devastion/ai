import { expect, test } from 'vitest';

import {
  applyMarkers,
  extractSteps,
  extractSuggestions,
  isFinished,
  parseSnapshot,
  planMarkdown,
  progressLines,
  slug,
  withoutSuggestions,
} from '../../lib/plan.ts';

const reply = `Intro
## Steps
1. **Add** the \`plan.ts\` extension
2) Wire the router
- not a step
## Optional follow-ups
1. Not required
## Next options
- Compare alternatives
- Review rollback risks
- Save plan
- ${'x'.repeat(81)}
- Check accessibility
- Fifth option`;

test('extracts only numbered steps from the steps section', () => {
  expect(extractSteps(reply)).toEqual([
    'Add the plan.ts extension',
    'Wire the router',
  ]);
  expect(extractSteps('No sections here\n1. Stray')).toEqual([]);
});

test('keeps at most three valid, distinct suggestions', () => {
  expect(extractSuggestions(reply, ['Save plan'])).toEqual([
    'Compare alternatives',
    'Review rollback risks',
    'Check accessibility',
  ]);
  expect(extractSuggestions('no section')).toEqual([]);
});

test('exports the plan without its suggestions', () => {
  const text = planMarkdown('Redesign *the* cache', reply);
  expect(text.startsWith('# Redesign the cache\n\nIntro')).toBe(true);
  expect(text).not.toContain('Next options');
  expect(withoutSuggestions('a\n## Next options\n- b\n## After\nc')).toBe(
    'a\n## After\nc',
  );
});

test('tracks only explicit markers for known steps', () => {
  const statuses = applyMarkers(
    ['pending', 'pending', 'pending'],
    'Working [ACTIVE:1] then [DONE:2] [SKIPPED:3] [DONE:9] [DONE:0]',
  );
  expect(statuses).toEqual(['active', 'done', 'skipped']);
  expect(isFinished(statuses)).toBe(false);
  expect(isFinished(['done', 'skipped'])).toBe(true);
  expect(progressLines(['a', 'b'], ['done', 'pending'])).toEqual([
    'Implementing · 1/2',
    '✓ a',
    '○ b',
  ]);
});

test('derives a safe default filename', () => {
  expect(slug('Fix the /plan command!')).toBe('plan-fix-the-plan-command.md');
  expect(slug('???')).toBe('plan-draft.md');
});

test('accepts only well-formed snapshots', () => {
  expect(parseSnapshot({ goal: 'g', text: 't', savedAt: 'now' })).toEqual({
    goal: 'g',
    text: 't',
    savedAt: 'now',
  });
  expect(parseSnapshot({ goal: 1 })).toBeUndefined();
  expect(parseSnapshot(null)).toBeUndefined();
});
