import { describe, expect, it } from 'vite-plus/test';
import { notificationSequence, tmuxPassthrough } from '../src/osc.ts';

describe('tmuxPassthrough', () => {
  it('wraps OSC 777 in a tmux DCS with every escape doubled', () => {
    const sequence = notificationSequence('agent: project', 'finished');
    expect(tmuxPassthrough(sequence)).toBe(
      '\u001bPtmux;\u001b\u001b]777;notify;agent: project;finished\u0007\u001b\\',
    );
  });
});
