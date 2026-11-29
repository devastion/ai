/* oxlint-disable max-statements -- one `it` per validation rule keeps the describe flat */
import { describe, expect, it } from 'vitest';

import type { AskUserParams, Option, Question } from '../src/types.ts';
import { validateParams } from '../src/validate.ts';

function opts(...labels: readonly string[]): Option[] {
  return labels.map((label) => ({ label }));
}

function question(over: Partial<Question> = {}): Question {
  return { header: 'Auth', question: 'Which auth?', options: opts('JWT', 'Session'), ...over };
}

function messageOf(params: AskUserParams): string | undefined {
  try {
    validateParams(params);
  } catch (error: unknown) {
    return error instanceof Error ? error.message : String(error);
  }
  return undefined;
}

function check(over: Partial<Question>): string | undefined {
  return messageOf({ questions: [question(over)] });
}

describe('validateParams', () => {
  it('accepts a valid call', () => {
    expect(check({ default: ['JWT'] })).toBeUndefined();
  });

  it('rejects zero and five questions', () => {
    expect(messageOf({ questions: [] })).toBe('ask_user: questions must contain 1–4 items, got 0');
    const five = Array.from({ length: 5 }, () => question());
    expect(messageOf({ questions: five })).toBe('ask_user: questions must contain 1–4 items, got 5');
  });

  it('rejects one and seven options', () => {
    expect(check({ options: opts('A') })).toBe('ask_user: questions[0].options must contain 2–6 items, got 1');
    const seven = opts('A', 'B', 'C', 'D', 'E', 'F', 'G');
    expect(messageOf({ questions: [question(), question({ options: seven })] })).toBe(
      'ask_user: questions[1].options must contain 2–6 items, got 7',
    );
  });

  it('rejects a bad header', () => {
    expect(check({ header: '  ' })).toBe('ask_user: questions[0].header must be 1–12 characters');
    expect(check({ header: 'x'.repeat(13) })).toBe('ask_user: questions[0].header must be 1–12 characters');
  });

  it('rejects an empty question', () => {
    expect(check({ question: ' ' })).toBe('ask_user: questions[0].question must not be empty');
  });

  it('rejects duplicate labels case-insensitively', () => {
    expect(check({ options: opts('JWT', 'jwt') })).toBe('ask_user: questions[0].options has duplicate label jwt');
  });

  it('rejects empty labels', () => {
    expect(check({ options: opts('', 'B') })).toContain('empty');
  });

  it('reserves Other', () => {
    expect(check({ options: opts('A', 'other') })).toBe('ask_user: Other is reserved; set allowOther instead');
  });

  it('rejects two recommended options', () => {
    const options = [
      { label: 'A', recommended: true },
      { label: 'B', recommended: true },
    ];
    expect(check({ options })).toBe('ask_user: questions[0] has more than one recommended option');
  });

  it('rejects a default that is not an option', () => {
    expect(check({ default: ['Nope'] })).toBe('ask_user: questions[0].default Nope is not an option');
  });

  it('rejects several defaults without multiSelect', () => {
    expect(check({ default: ['JWT', 'Session'] })).toBe(
      'ask_user: questions[0].default has 2 entries but multiSelect is false',
    );
    expect(check({ multiSelect: true, default: ['JWT', 'Session'] })).toBeUndefined();
  });

  it('rejects params over 8192 characters', () => {
    const long = { label: 'A', description: 'x'.repeat(9000) };
    expect(check({ options: [long, { label: 'B' }] })).toBe(
      'ask_user: questions too long; shorten options and descriptions',
    );
  });
});
