import { describe, expect, it } from 'vitest';

import { firstLine, sanitizeForTerminal, stripControl, truncate } from '../src/format.ts';
import { buildMessage } from '../src/message.ts';

describe('buildMessage', () => {
  it('builds a done message with a summary line', () => {
    expect(
      buildMessage('done', {
        cwd: '/work/proj',
        sessionName: 'auth',
        durationSec: 185,
        summaryText: '\nRefactored X.\nMore',
      }),
    ).toStrictEqual({
      title: 'pi · auth',
      body: 'Done in 3m 05s\nRefactored X.',
      pushBody: 'Done in 3m 05s',
    });
  });

  it('omits the summary when the assistant wrote no text', () => {
    expect(buildMessage('done', { cwd: '/work/proj', durationSec: 9, summaryText: '' }).body).toBe('Done in 9s');
    expect(buildMessage('done', { cwd: '/work/proj', durationSec: 9 }).body).toBe('Done in 9s');
  });

  it('titles an unnamed session with the directory name', () => {
    expect(buildMessage('done', { cwd: '/work/proj' }).title).toBe('pi · proj');
    expect(buildMessage('done', { cwd: '/work/proj', sessionName: '  ' }).title).toBe('pi · proj');
  });

  it('cuts the summary to 120 characters', () => {
    const { body } = buildMessage('done', { cwd: '/x', summaryText: 'a'.repeat(300) });
    expect(body.split('\n')[1]).toHaveLength(120);
  });

  it('words aborted and error runs', () => {
    expect(buildMessage('aborted', { cwd: '/x', durationSec: 61 }).body).toBe('Stopped after 1m 01s');
    expect(buildMessage('error', { cwd: '/x', durationSec: 4800 }).body).toBe('Failed after 1h 20m');
    expect(buildMessage('error', { cwd: '/x' }).body).toBe('Failed');
  });

  it('shows the dialog label locally and a generic label in the push', () => {
    const message = buildMessage('waiting', {
      cwd: '/x',
      label: 'guard',
      pushLabel: 'a confirmation',
    });
    expect(message.body).toBe('Waiting for you: guard');
    expect(message.pushBody).toBe('Waiting for you: a confirmation');
  });

  it('falls back to "a question"', () => {
    expect(buildMessage('waiting', { cwd: '/x' }).body).toBe('Waiting for you: a question');
  });

  it('names the subagent', () => {
    expect(buildMessage('subagent-done', { cwd: '/x', subagentName: 'scout' }).body).toBe('Subagent scout finished');
  });

  it('uses the override as the whole body', () => {
    expect(buildMessage('done', { cwd: '/x', override: 'Test notification', summaryText: 'x' })).toMatchObject({
      body: 'Test notification',
      pushBody: 'Test notification',
    });
  });
});

describe('format helpers', () => {
  it('removes C0, DEL and C1 control characters and turns line breaks into spaces', () => {
    expect(stripControl('a\u001B]0;x\u0007b\nc\u009Bd\u007Fe')).toBe('a]0;xb cde');
  });

  it('also removes the semicolon for terminals', () => {
    expect(sanitizeForTerminal('a;b\u0007')).toBe('ab');
  });

  it('truncates by code points', () => {
    expect(truncate('abcdef', 4)).toBe('abc…');
    expect(truncate('abc', 4)).toBe('abc');
    expect(truncate('😀😀😀', 2)).toBe('😀…');
  });

  it('finds the first non-empty line', () => {
    expect(firstLine('\n  \n  hi  \nthere')).toBe('hi');
    expect(firstLine('')).toBe('');
  });
});
