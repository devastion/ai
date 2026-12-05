import { describe, expect, it } from 'vitest';

import { encode, pickSequence, resolveSequence } from '../src/channels/terminal.ts';

describe('pickSequence', () => {
  it.each([
    [{ KITTY_WINDOW_ID: '1' }, 'osc99'],
    [{ TERM_PROGRAM: 'WezTerm' }, 'osc9'],
    [{ TERM_PROGRAM: 'iTerm.app' }, 'osc9'],
    [{ TERM_PROGRAM: 'ghostty' }, 'osc9'],
    [{ WT_SESSION: 'abc' }, 'osc9'],
    [{ TERM: 'foot-extra' }, 'osc777'],
    [{ TERM: 'xterm-256color' }, 'bell'],
    [{}, 'bell'],
  ] as const)('%j picks %s', (env, expected) => {
    expect(pickSequence(env)).toBe(expected);
  });

  it('prefers kitty over a TERM_PROGRAM match', () => {
    expect(pickSequence({ KITTY_WINDOW_ID: '1', TERM_PROGRAM: 'WezTerm' })).toBe('osc99');
  });

  it('honours an explicit setting', () => {
    expect(resolveSequence('osc777', { KITTY_WINDOW_ID: '1' })).toBe('osc777');
    expect(resolveSequence('auto', { KITTY_WINDOW_ID: '1' })).toBe('osc99');
  });
});

describe('encode', () => {
  const text = { title: 'pi · auth', body: 'Done in 9s' };

  it('writes each sequence form', () => {
    expect(encode('osc9', text, false)).toBe('\u001B]9;pi · auth: Done in 9s\u0007');
    expect(encode('osc777', text, false)).toBe('\u001B]777;notify;pi · auth;Done in 9s\u0007');
    expect(encode('osc99', text, false)).toBe('\u001B]99;;pi · auth: Done in 9s\u001B\\');
    expect(encode('bell', text, false)).toBe('\u0007');
    expect(encode('off', text, false)).toBe('');
  });

  it('removes control characters so a body cannot end the sequence early', () => {
    const encoded = encode('osc9', { title: 't', body: 'x\u001B]0;x\u0007y' }, false);

    expect(encoded).toBe('\u001B]9;t: x]0xy\u0007');
    expect(encoded.split('\u001B')).toHaveLength(2);
    expect(encoded.split('\u0007')).toHaveLength(2);
  });

  it('cuts the body to 200 characters', () => {
    const encoded = encode('osc9', { title: 't', body: 'b'.repeat(500) }, false);

    expect(encoded).toBe(`\u001B]9;t: ${'b'.repeat(199)}…\u0007`);
  });

  it('wraps for tmux passthrough with every ESC doubled', () => {
    expect(encode('osc9', text, true)).toBe('\u001BPtmux;\u001B\u001B]9;pi · auth: Done in 9s\u0007\u001B\\');
    expect(encode('osc99', text, true)).toBe(
      '\u001BPtmux;\u001B\u001B]99;;pi · auth: Done in 9s\u001B\u001B\\\u001B\\',
    );
  });

  it('leaves a bell unwrapped in tmux', () => {
    expect(encode('bell', text, true)).toBe('\u0007');
  });
});
