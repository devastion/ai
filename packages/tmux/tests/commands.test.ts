import { describe, expect, it } from 'vite-plus/test';
import { setStateArgs, unsetStateArgs } from '../src/commands.ts';

describe('tmux commands', () => {
  it('sets @pi_state on the window that holds the pane', () => {
    expect(setStateArgs('%3', 'working')).toEqual([
      'set-option',
      '-w',
      '-t',
      '%3',
      '@pi_state',
      'working',
    ]);
  });

  it('writes waiting as blocked, the word tmux status formats match', () => {
    expect(setStateArgs('%3', 'waiting').at(-1)).toBe('blocked');
  });

  it('unsets @pi_state on the pane window', () => {
    expect(unsetStateArgs('%3')).toEqual([
      'set-option',
      '-w',
      '-u',
      '-t',
      '%3',
      '@pi_state',
    ]);
  });
});
