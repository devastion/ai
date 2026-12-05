import { describe, expect, it } from 'vitest';

import { classifyCommitStyle, isConventionalSubject } from '../src/style.ts';

describe('classifyCommitStyle', () => {
  it('defaults to imperative for empty history and ties', () => {
    expect(classifyCommitStyle([])).toBe('imperative');
    expect(classifyCommitStyle(['feat: add item', 'Add item'])).toBe('imperative');
    expect(classifyCommitStyle(['Add item', 'fix: repair item', 'docs: explain item'])).toBe('conventional');
    expect(classifyCommitStyle(['Add item', 'Fix item', 'feat: add item'])).toBe('imperative');
  });

  it('counts lowercase conventional-shaped prefixes such as deps in history', () => {
    expect(classifyCommitStyle(['deps: update packages', 'Add item', 'fix: repair item'])).toBe('conventional');
  });

  it('uses only the first 30 non-merge subjects in newest-first order', () => {
    const newestFirst = Object.freeze([...Array.from({ length: 30 }, () => 'Add item'), 'feat: add item']);

    expect(classifyCommitStyle(newestFirst)).toBe('imperative');
    expect(classifyCommitStyle([...Array.from({ length: 30 }, () => 'fix: repair item'), 'Add item'])).toBe(
      'conventional',
    );
    expect(newestFirst).toHaveLength(31);
  });
});

describe('isConventionalSubject', () => {
  it('accepts standard types, scopes and breaking markers', () => {
    for (const subject of [
      ...['feat', 'fix', 'docs', 'style', 'refactor', 'perf', 'test', 'build', 'ci', 'chore', 'revert'].map(
        (type) => `${type}: update item`,
      ),
      'feat(ui): add feature',
      'fix(core)!: change API',
      'feat!: change API',
      'deps: update packages',
      'feature: add item',
    ]) {
      expect(isConventionalSubject(subject)).toStrictEqual(true);
    }
  });

  it('rejects malformed prefixes and missing summaries', () => {
    for (const subject of [
      'Feat: add item',
      'feat:add item',
      'feat: ',
      'feat(): add item',
      'feat(two words): add item',
      'feat((ui)): add item',
      'feat! (ui): add item',
      'Add item',
    ]) {
      expect(isConventionalSubject(subject)).toStrictEqual(false);
    }
  });
});
