/* oxlint-disable typescript/prefer-readonly-parameter-types -- map callbacks over mutable detail arrays */
import { describe, expect, it } from 'vitest';

import { buildResult, defaultAnswers, noAnswers } from '../src/result.ts';
import type { Question, Status } from '../src/types.ts';

const questions: Question[] = [
  {
    header: 'Auth',
    question: 'Which auth?',
    options: [{ label: 'JWT' }, { label: 'Session' }],
    default: ['JWT'],
  },
  { header: 'DB', question: 'Which db?', options: [{ label: 'PG' }, { label: 'SQLite' }] },
];

describe('buildResult', () => {
  it('formats answered lines with other text', () => {
    const result = buildResult(
      'answered',
      questions,
      [
        { header: 'Auth', selected: ['JWT', 'Session'], source: 'user' },
        { header: 'DB', selected: [], other: 'Mongo', source: 'user' },
      ],
      5,
    );
    expect(result.content[0]?.text).toBe('Auth: JWT, Session\nDB: other: Mongo');
    expect(result.details.durationMs).toBe(5);
    expect(result.structuredContent).toBe(result.details);
  });

  it('tells the model not to ask again after a dismissal', () => {
    const result = buildResult('cancelled', questions, noAnswers(questions), 1);
    expect(result.content[0]?.text).toContain('Do not ask them again this turn.');
    expect(result.details.answers.map((a) => a.source)).toStrictEqual(['none', 'none']);
  });

  it('uses defaults when every question has one', () => {
    const one = questions.slice(0, 1);
    const result = buildResult('unavailable', one, defaultAnswers(one), 1);
    expect(result.content[0]?.text).toBe(
      'Auth: JWT (default)\nNo user was available; these are your defaults. State them as assumptions in your reply.',
    );
  });

  it('asks for explicit assumptions when a question has no default', () => {
    const result = buildResult('unavailable', questions, defaultAnswers(questions), 1);
    expect(result.content[0]?.text).toMatch(/^No user is available to answer\./u);
    expect(result.details.answers.map((a) => a.source)).toStrictEqual(['default', 'none']);
  });

  it('words the timeout in minutes', () => {
    const result = buildResult('timeout', questions, defaultAnswers(questions), 1, 600_000);
    expect(result.content[0]?.text).toMatch(/^No answer within 10 minutes\. /u);
  });

  it('fills every detail field and never sets isError', () => {
    for (const status of ['answered', 'cancelled', 'timeout', 'unavailable'] as Status[]) {
      const result = buildResult(status, questions, defaultAnswers(questions), 3);
      expect(Object.keys(result.details).toSorted()).toStrictEqual(['answers', 'durationMs', 'questions', 'status']);
      expect(result.details.status).toBe(status);
      expect(result).not.toHaveProperty('isError');
    }
  });
});
