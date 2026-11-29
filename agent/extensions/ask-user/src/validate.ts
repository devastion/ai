import type { AskUserParams, Question } from './types.ts';

const MIN_QUESTIONS = 1;
const MAX_QUESTIONS = 4;
const MIN_OPTIONS = 2;
const MAX_OPTIONS = 6;
const MAX_HEADER = 12;
const MAX_PARAMS_LENGTH = 8192;

function fail(message: string): never {
  throw new Error(`ask_user: ${message}`);
}

function checkLabels(question: Question, at: string): void {
  const seen = new Set<string>();
  for (const option of question.options) {
    const label = option.label.trim().toLowerCase();
    if (label === '') {
      fail(`${at}.options has duplicate label ${option.label} (empty labels are not allowed)`);
    }
    if (seen.has(label)) {
      fail(`${at}.options has duplicate label ${option.label}`);
    }
    seen.add(label);
  }
  if (seen.has('other') || seen.has('other…')) {
    fail('Other is reserved; set allowOther instead');
  }
}

function checkDefault(question: Question, at: string): void {
  const defaults = question.default ?? [];
  const labels = new Set(question.options.map((option) => option.label));
  for (const value of defaults) {
    if (!labels.has(value)) {
      fail(`${at}.default ${value} is not an option`);
    }
  }
  if (question.multiSelect !== true && defaults.length > 1) {
    fail(`${at}.default has ${String(defaults.length)} entries but multiSelect is false`);
  }
}

function checkShape(question: Question, at: string): void {
  const count = question.options.length;
  if (count < MIN_OPTIONS || count > MAX_OPTIONS) {
    fail(
      `${at}.options must contain ${String(MIN_OPTIONS)}–${String(MAX_OPTIONS)} items, got ${String(count)}`,
    );
  }
  const header = question.header.trim().length;
  if (header < 1 || header > MAX_HEADER) {
    fail(`${at}.header must be 1–${String(MAX_HEADER)} characters`);
  }
  if (question.question.trim() === '') {
    fail(`${at}.question must not be empty`);
  }
}

function checkQuestion(question: Question, index: number): void {
  const at = `questions[${String(index)}]`;
  checkShape(question, at);
  checkLabels(question, at);
  if (question.options.filter((option) => option.recommended === true).length > 1) {
    fail(`${at} has more than one recommended option`);
  }
  checkDefault(question, at);
}

/** Throws an `Error` for the first violation. Pure: no I/O. */
export function validateParams(params: AskUserParams): void {
  const count = params.questions.length;
  if (count < MIN_QUESTIONS || count > MAX_QUESTIONS) {
    fail(
      `questions must contain ${String(MIN_QUESTIONS)}–${String(MAX_QUESTIONS)} items, got ${String(count)}`,
    );
  }
  for (const [index, question] of params.questions.entries()) {
    checkQuestion(question, index);
  }
  if (JSON.stringify(params).length > MAX_PARAMS_LENGTH) {
    fail('questions too long; shorten options and descriptions');
  }
}
