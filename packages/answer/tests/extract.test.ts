import { describe, expect, it } from 'vite-plus/test';
import { answersMessage, parseQuestions } from '../src/extract.ts';

describe('parseQuestions', () => {
  it('parses a fenced json block', () => {
    const text =
      'Two things first.\n```json\n{"questions":[{"question":"Which port?"}]}\n```';
    expect(parseQuestions(text)).toEqual([{ question: 'Which port?' }]);
  });

  it('parses json wrapped in prose', () => {
    const text =
      'Sure. {"questions":[{"question":"Keep logs?","options":["yes","no"]}]} Thanks.';
    expect(parseQuestions(text)).toEqual([
      { question: 'Keep logs?', options: ['yes', 'no'] },
    ]);
  });

  it('returns an empty list for no questions', () => {
    expect(parseQuestions('{"questions":[]}')).toEqual([]);
  });

  it('returns undefined for non-json', () => {
    expect(parseQuestions('Which port do you want?')).toBeUndefined();
    expect(parseQuestions('[1, 2]')).toBeUndefined();
  });

  it('drops malformed entries and dedupes options', () => {
    const text = JSON.stringify({
      questions: [
        { question: '' },
        { context: 'no question text' },
        { question: ' Keep logs? ', options: ['yes', 'yes', '', ' no '] },
      ],
    });
    expect(parseQuestions(text)).toEqual([
      { question: 'Keep logs?', options: ['yes', 'no'] },
    ]);
  });
});

describe('answersMessage', () => {
  it('formats answers with (no answer) for blanks', () => {
    expect(
      answersMessage([
        { question: 'Which port?', answer: '8080' },
        { question: 'Keep logs?', answer: '' },
      ]),
    ).toBe(
      'My answers to your questions:\n\nQ: Which port?\nA: 8080\n\nQ: Keep logs?\nA: (no answer)',
    );
  });
});
